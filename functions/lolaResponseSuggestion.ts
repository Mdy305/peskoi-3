import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Suggest responses to client messages based on tone and urgency
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { message, customer_id, merchant_id } = await req.json();

    if (!message) {
      return Response.json({ error: 'message required' }, { status: 400 });
    }

    // Analyze message tone and urgency
    const analysis = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `Analyze this client message:

"${message}"

Determine:
1. Tone (positive, neutral, negative, urgent)
2. Intent (booking, question, complaint, cancellation, rescheduling)
3. Urgency level (low, medium, high, critical)
4. Requires action (yes/no)`,
      response_json_schema: {
        type: "object",
        properties: {
          tone: { type: "string" },
          intent: { type: "string" },
          urgency: { type: "string" },
          requires_action: { type: "boolean" }
        }
      }
    });

    // Get customer context if available
    let customerContext = '';
    if (customer_id && merchant_id) {
      const profiles = await base44.asServiceRole.entities.CustomerProfile.filter({
        merchant_id,
        square_customer_id: customer_id
      });

      if (profiles.length > 0) {
        const profile = profiles[0];
        customerContext = `\nCustomer context: ${profile.total_visits || 0} visits, ${profile.tags?.join(', ') || 'standard'}`;
      }
    }

    // Generate response suggestions
    const suggestions = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `Client message: "${message}"
Tone: ${analysis.tone}
Intent: ${analysis.intent}
Urgency: ${analysis.urgency}
${customerContext}

Generate 3 response options:
1. Quick/casual (valley-girl friendly, 1 sentence)
2. Professional (warm but formal, 2 sentences)
3. Detailed (thorough explanation, 3-4 sentences)

Match the tone to the situation. If urgent or negative, be empathetic and solution-focused.
If it's a booking request, confirm you'll check availability.
If it's a complaint, acknowledge and offer to resolve.

Return ONLY the 3 response options.`,
      response_json_schema: {
        type: "object",
        properties: {
          quick: { type: "string" },
          professional: { type: "string" },
          detailed: { type: "string" }
        }
      }
    });

    return Response.json({
      analysis: {
        tone: analysis.tone,
        intent: analysis.intent,
        urgency: analysis.urgency,
        requires_action: analysis.requires_action
      },
      suggestions: {
        quick: suggestions.quick,
        professional: suggestions.professional,
        detailed: suggestions.detailed
      },
      recommendation: analysis.urgency === 'critical' || analysis.urgency === 'high' 
        ? 'Respond immediately' 
        : analysis.requires_action 
          ? 'Respond within 2 hours' 
          : 'Can wait until end of day'
    });

  } catch (error) {
    console.error('Response suggestion error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});