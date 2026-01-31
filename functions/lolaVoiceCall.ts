import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

const TWILIO_ACCOUNT_SID = Deno.env.get('TWILIO_ACCOUNT_SID');
const TWILIO_AUTH_TOKEN = Deno.env.get('TWILIO_ACCOUNT_SECRET');

Deno.serve(async (req) => {
  try {
    // Twilio webhook - no auth required
    const formData = await req.formData();
    const callSid = formData.get('CallSid');
    const from = formData.get('From');
    const to = formData.get('To');
    const callStatus = formData.get('CallStatus');

    const base44 = createClientFromRequest(req);

    // Match incoming number to business (multi-tenant)
    const businesses = await base44.asServiceRole.entities.Business.filter({
      twilio_phone_number: to
    });

    if (businesses.length === 0) {
      console.error('No business found for number:', to);
      return new Response(twilioError('Configuration error'), {
        headers: { 'Content-Type': 'text/xml' }
      });
    }
    const business = businesses[0];

    // Log call
    await base44.asServiceRole.entities.CallLog.create({
      merchant_id: business.merchant_id,
      business_id: business.id,
      call_sid: callSid,
      from_number: from,
      to_number: to,
      call_type: 'incoming',
      status: callStatus === 'completed' ? 'completed' : 'in_progress'
    });

    // Initial greeting
    const greeting = `<Response>
      <Gather input="speech" action="/api/functions/lolaVoiceProcess" method="POST" timeout="5" speechTimeout="auto">
        <Say voice="Polly.Joanna" language="en-US">
          ${business.business_name}, this is Lola. How may I assist you?
        </Say>
      </Gather>
      <Say voice="Polly.Joanna">I didn't catch that. Goodbye.</Say>
      <Hangup/>
    </Response>`;

    return new Response(greeting, {
      headers: { 'Content-Type': 'text/xml' }
    });

  } catch (error) {
    console.error('Voice call error:', error);
    return new Response(twilioError('System error'), {
      headers: { 'Content-Type': 'text/xml' }
    });
  }
});

function twilioError(message) {
  return `<Response>
    <Say voice="Polly.Joanna">I apologize, ${message}. Please call back.</Say>
    <Hangup/>
  </Response>`;
}