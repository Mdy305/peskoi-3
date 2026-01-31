import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (user?.role !== 'admin') {
      return Response.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    const { client_id, message, channel = 'sms' } = await req.json();

    if (!client_id || !message) {
      return Response.json({ error: 'client_id and message required' }, { status: 400 });
    }

    const businesses = await base44.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ error: 'No business configured' }, { status: 400 });
    }
    const business = businesses[0];

    // Send via appropriate channel
    if (channel === 'sms' && business.twilio_phone_number) {
      const smsRes = await base44.functions.invoke('sendSMS', {
        to: client_id,
        message: message
      });

      if (!smsRes.data?.success) {
        throw new Error('SMS send failed');
      }
    }

    // Create outreach attempt record
    await base44.entities.OutreachAttempt.create({
      client_phone: client_id,
      trigger_reason: 'proactive_outreach',
      channel: channel,
      message_sent: message,
      response_status: 'pending'
    });

    // Log
    await base44.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_message_sent',
      actor: 'LOLA',
      actor_role: 'ai',
      trigger: 'proactive_outreach',
      client_id_hash: btoa(client_id).substring(0, 16),
      parameters: { channel, message_preview: message.substring(0, 50) },
      outcome: 'success',
      timestamp: new Date().toISOString()
    });

    return Response.json({
      success: true,
      message: 'Outreach sent successfully'
    });

  } catch (error) {
    console.error('Execute outreach error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});