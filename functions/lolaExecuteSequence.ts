import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { sequence } = await req.json();

    if (!sequence || !sequence.client_name) {
      return Response.json({ error: 'Sequence data required' }, { status: 400 });
    }

    // Create outreach attempt record
    const outreachRecord = await base44.asServiceRole.entities.OutreachAttempt.create({
      client_name: sequence.client_name,
      client_phone: sequence.client_phone,
      client_email: sequence.client_email,
      trigger_reason: sequence.sequence_type,
      channel: sequence.channel || 'sms',
      message_sent: sequence.message,
      days_since_last_visit: sequence.days_since_trigger,
      last_service: sequence.last_service,
      response_status: 'pending'
    });

    // If SMS and phone number exists, send via Twilio
    if (sequence.channel === 'sms' && sequence.client_phone) {
      try {
        await base44.asServiceRole.functions.invoke('sendSMS', {
          to: sequence.client_phone,
          message: sequence.message
        });
      } catch (error) {
        console.log('SMS send failed:', error.message);
      }
    }

    return Response.json({
      success: true,
      outreach_id: outreachRecord.id,
      message: 'Follow-up sequence initiated'
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});