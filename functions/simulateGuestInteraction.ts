import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { scenario } = await req.json();

    // Get brand DNA for context
    const businesses = await base44.asServiceRole.entities.Business.filter({
      created_by: user.email
    });

    const brandDNA = businesses[0]?.brand_dna || {};

    // Simulate guest interaction based on scenario
    const scenarios = {
      'booking_request': {
        message: 'Guest asked to book a haircut for tomorrow',
        intent: 'booking',
        interaction_type: 'voice'
      },
      'reschedule': {
        message: 'Guest called to reschedule an appointment',
        intent: 'reschedule',
        interaction_type: 'voice'
      },
      'question': {
        message: 'Guest asked about pricing and availability',
        intent: 'information',
        interaction_type: 'sms'
      },
      'voicemail': {
        message: 'Guest left a voicemail',
        intent: 'unknown',
        interaction_type: 'voice'
      },
      'product_inquiry': {
        message: 'Guest asked about product recommendations',
        intent: 'product',
        interaction_type: 'chat'
      }
    };

    const selectedScenario = scenarios[scenario] || scenarios['booking_request'];

    // Log the simulated interaction
    await base44.functions.invoke('logGuestInteraction', {
      interaction_type: selectedScenario.interaction_type,
      client_phone: '+15555550100',
      message: selectedScenario.message,
      intent: selectedScenario.intent,
      outcome: 'test'
    });

    return Response.json({
      success: true,
      scenario: selectedScenario.message,
      note: 'Test interaction logged to Activity'
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});