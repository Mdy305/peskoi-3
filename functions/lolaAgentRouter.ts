import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { agent_name, conversation_state, message, client_id } = await req.json();

    if (!agent_name || !message) {
      return Response.json({ error: 'agent_name and message required' }, { status: 400 });
    }

    const businesses = await base44.asServiceRole.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ error: 'No business configured' }, { status: 400 });
    }
    const business = businesses[0];

    // Load client memory for context
    let clientMemory = null;
    if (client_id) {
      const memories = await base44.asServiceRole.entities.ClientMemory.filter({
        merchant_id: business.merchant_id,
        client_id: client_id
      });
      clientMemory = memories.length > 0 ? memories[0] : null;
    }

    // Build context for the agent
    const context = {
      business_name: business.business_name,
      services: business.services || [],
      business_hours: business.business_hours || {},
      client_preferences: clientMemory?.preferences || {},
      client_history: {
        total_visits: clientMemory?.interaction_summary?.successful_bookings || 0,
        last_visit: clientMemory?.interaction_summary?.last_booking,
        behavior_pattern: clientMemory?.behavior_pattern
      },
      conversation_history: conversation_state?.messages || []
    };

    // Invoke the specialized agent
    const agentResponse = await base44.asServiceRole.agents.addMessage(
      { agent_name, id: conversation_state?.conversation_id },
      {
        role: 'user',
        content: `Context: ${JSON.stringify(context)}\n\nClient message: ${message}`
      }
    );

    // Extract action from agent response
    const action = await extractAction(agentResponse, agent_name, base44);

    // Log agent interaction
    await base44.asServiceRole.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_message_sent',
      actor: `LOLA_${agent_name}`,
      actor_role: 'ai',
      trigger: 'specialized_agent',
      client_id_hash: client_id ? btoa(client_id).substring(0, 16) : null,
      parameters: { agent: agent_name, action: action?.type },
      outcome: 'success',
      timestamp: new Date().toISOString()
    });

    return Response.json({
      success: true,
      response: agentResponse.content,
      action: action,
      conversation_id: agentResponse.conversation_id,
      should_escalate: action?.type === 'escalate'
    });

  } catch (error) {
    console.error('Agent router error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});

async function extractAction(agentResponse, agentName, base44) {
  // Parse agent response for actionable items
  const content = agentResponse.content?.toLowerCase() || '';

  if (agentName === 'booking_specialist') {
    if (content.includes('confirming') || content.includes('booking')) {
      return { type: 'execute_booking' };
    }
    if (content.includes('checking availability')) {
      return { type: 'check_availability' };
    }
  }

  if (agentName === 'complaint_resolver') {
    if (content.includes('escalate') || content.includes('manager') || content.includes('owner')) {
      return { type: 'escalate', reason: 'client_request' };
    }
    if (content.includes('refund') || content.includes('discount')) {
      return { type: 'require_approval', action: 'compensation' };
    }
  }

  if (agentName === 'recommendation_specialist') {
    if (content.includes('would you like') || content.includes('recommend')) {
      return { type: 'suggest', category: 'service' };
    }
  }

  return { type: 'continue', needs_response: true };
}