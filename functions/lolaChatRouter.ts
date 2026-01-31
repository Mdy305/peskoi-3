import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { message, channel, client_id, metadata } = await req.json();

    // Supported channels: website, instagram, whatsapp, sms, google, facebook
    const validChannels = ['website', 'instagram', 'whatsapp', 'sms', 'google', 'facebook'];
    if (!validChannels.includes(channel)) {
      return Response.json({ error: 'Invalid channel' }, { status: 400 });
    }

    // Fetch business
    const businesses = await base44.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ error: 'Business not configured' }, { status: 400 });
    }
    const business = businesses[0];

    // Route to LOLA orchestrator
    const lolaResponse = await base44.functions.invoke('lolaOrchestrator', {
      message,
      channel,
      client_id,
      context: metadata || {}
    });

    const lola = lolaResponse.data;

    // Log conversation
    await base44.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_message_sent',
      actor: 'LOLA',
      actor_role: 'ai',
      trigger: `${channel}_message`,
      client_id_hash: client_id ? hashClientId(client_id) : null,
      parameters: { channel, intent: lola.intent },
      outcome: 'success',
      timestamp: new Date().toISOString()
    });

    // Execute actions if needed
    if (lola.action === 'execute' && lola.execution) {
      await executeAction(lola.execution, business, client_id, base44);
    }

    return Response.json({
      response: lola.response,
      action: lola.action,
      intent: lola.intent,
      requires_human: lola.action === 'escalate'
    });

  } catch (error) {
    console.error('Chat router error:', error);
    return Response.json({ 
      error: 'I apologize, I encountered an issue. Let me connect you with my colleague.',
      escalate: true 
    }, { status: 500 });
  }
});

async function executeAction(execution, business, client_id, base44) {
  if (execution.type === 'booking') {
    await base44.functions.invoke('universalBooking', {
      service_name: execution.service,
      date: execution.slot.date,
      time: execution.slot.time,
      client_phone: client_id
    });
  } else if (execution.type === 'cancel') {
    await base44.entities.Appointment.update(execution.appointment_id, {
      status: 'cancelled'
    });
  } else if (execution.type === 'human_handoff') {
    // Trigger human notification
    await base44.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_message_sent',
      actor: 'LOLA',
      actor_role: 'ai',
      parameters: { escalation: true, client_id },
      outcome: 'pending',
      timestamp: new Date().toISOString()
    });
  }
}

function hashClientId(client_id) {
  return btoa(client_id).substring(0, 16);
}