import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const formData = await req.formData();
    const from = formData.get('From');
    const to = formData.get('To');
    const body = formData.get('Body');
    const messageSid = formData.get('MessageSid');

    const base44 = createClientFromRequest(req);

    // Match incoming number to business (multi-tenant)
    const businesses = await base44.asServiceRole.entities.Business.filter({
      twilio_phone_number: to
    });

    if (businesses.length === 0) {
      console.error('No business found for number:', to);
      return new Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', {
        headers: { 'Content-Type': 'text/xml' }
      });
    }
    const business = businesses[0];

    // Route to LOLA chat router
    const lolaResponse = await base44.asServiceRole.functions.invoke('lolaChatRouter', {
      message: body,
      channel: 'sms',
      client_id: from,
      metadata: { message_sid: messageSid }
    });

    const lola = lolaResponse.data;

    // Log interaction
    await base44.asServiceRole.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_message_sent',
      actor: 'LOLA',
      actor_role: 'ai',
      trigger: 'sms_message',
      client_id_hash: btoa(from).substring(0, 16),
      parameters: { channel: 'sms', intent: lola.intent },
      outcome: 'success',
      timestamp: new Date().toISOString()
    });

    // Respond via SMS
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${lola.response}</Message>
</Response>`;

    return new Response(twiml, {
      headers: { 'Content-Type': 'text/xml' }
    });

  } catch (error) {
    console.error('SMS handler error:', error);
    return new Response('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', {
      headers: { 'Content-Type': 'text/xml' }
    });
  }
});