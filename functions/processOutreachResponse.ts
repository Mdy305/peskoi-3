import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { outreach_id, response_text, client_phone } = await req.json();

    // Get outreach attempt
    const outreach = await base44.entities.OutreachAttempt.filter({ id: outreach_id });
    if (!outreach || outreach.length === 0) {
      return Response.json({ error: 'Outreach not found' }, { status: 404 });
    }

    const attempt = outreach[0];

    // Analyze response intent using AI
    const intentPrompt = `Analyze this client response to determine booking intent.

Original Message: "${attempt.message_sent}"

Client Response: "${response_text}"

Determine:
1. Intent level (high/medium/low/none)
2. Whether they want to book
3. Any questions or concerns
4. Suggested follow-up action

Return ONLY valid JSON:
{
  "intent_level": "high",
  "wants_to_book": true,
  "questions": ["asks about pricing"],
  "follow_up_action": "send_booking_link"
}`;

    const intent = await base44.integrations.Core.InvokeLLM({
      prompt: intentPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          intent_level: { type: "string" },
          wants_to_book: { type: "boolean" },
          questions: { type: "array", items: { type: "string" } },
          follow_up_action: { type: "string" }
        }
      }
    });

    // Update outreach status with timing feedback
    let newStatus = 'responded';
    if (intent.wants_to_book) {
      newStatus = 'booked';
    }

    const responseDate = new Date();
    const sentDate = new Date(attempt.created_date);
    const responseDelayHours = (responseDate - sentDate) / (1000 * 60 * 60);

    await base44.asServiceRole.entities.OutreachAttempt.update(outreach_id, {
      response_status: newStatus,
      response_date: responseDate.toISOString(),
      client_interest_level: intent.intent_level
    });

    // FEEDBACK LOOP: Store successful timing data
    // This data will be used by analyzeOptimalTiming for future predictions
    console.log(`✓ TIMING FEEDBACK: Client responded in ${responseDelayHours.toFixed(1)}h to message sent at ${sentDate.getHours()}:00 on day ${sentDate.getDay()}`);

    // Handle high-intent responses automatically
    if (intent.wants_to_book && intent.intent_level === 'high') {
      // Trigger AI booking assistant
      try {
        await base44.functions.invoke('aiScheduleAppointment', {
          client_name: attempt.client_name,
          client_phone: attempt.client_phone,
          client_email: attempt.client_email,
          service_description: attempt.suggested_service || 'preferred service',
          notes: `Follow-up from outreach campaign - client responded positively`
        });

        // Update campaign booking count
        const campaigns = await base44.entities.BookingCampaign.filter({
          status: 'active'
        });

        if (campaigns.length > 0) {
          const campaign = campaigns[0];
          await base44.asServiceRole.entities.BookingCampaign.update(campaign.id, {
            booking_count: (campaign.booking_count || 0) + 1
          });
        }

      } catch (e) {
        console.error('Auto-booking failed:', e);
      }
    }

    // Schedule intelligent follow-up if needed
    if (intent.follow_up_action && intent.follow_up_action !== 'none') {
      const followUpDelay = intent.intent_level === 'high' ? 2 : 
                           intent.intent_level === 'medium' ? 24 : 48;

      const followUpTime = new Date();
      followUpTime.setHours(followUpTime.getHours() + followUpDelay);

      // Generate personalized follow-up
      const followUpPrompt = `Generate a natural follow-up message based on client response.

Client said: "${response_text}"
Their questions: ${JSON.stringify(intent.questions)}
Intent level: ${intent.intent_level}

Create a warm, personal follow-up (max 160 chars for SMS) that:
- Addresses their questions naturally
- Feels conversational, not automated
- Ends with gentle booking prompt if appropriate

Return ONLY the message text.`;

      const followUpMessage = await base44.integrations.Core.InvokeLLM({
        prompt: followUpPrompt
      });

      // Log scheduled follow-up
      await base44.asServiceRole.entities.OutreachAttempt.create({
        client_name: attempt.client_name,
        client_phone: attempt.client_phone,
        client_email: attempt.client_email,
        trigger_reason: 'follow_up',
        channel: attempt.channel,
        message_sent: followUpMessage,
        response_status: 'pending',
        client_value_tier: attempt.client_value_tier
      });
    }

    return Response.json({
      success: true,
      intent_detected: intent.intent_level,
      booking_triggered: intent.wants_to_book,
      follow_up_scheduled: !!intent.follow_up_action
    });

  } catch (error) {
    console.error('Process outreach response error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});