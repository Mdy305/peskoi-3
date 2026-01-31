import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const formData = await req.formData();
    const callSid = formData.get('CallSid');
    const from = formData.get('From');
    const callStatus = formData.get('CallStatus');

    // Initialize Twilio response
    let twiml = '<?xml version="1.0" encoding="UTF-8"?><Response>';

    if (callStatus === 'ringing') {
      // Incoming call - greet and gather intent
      twiml += '<Gather input="speech" timeout="5" action="/api/functions/twilioProcessIntent">';
      twiml += '<Say voice="Polly.Joanna">Hello, you\'ve reached PESKOI. How can I help you today?</Say>';
      twiml += '</Gather>';
      twiml += '<Say>Sorry, I didn\'t catch that. Please call back.</Say>';
    }

    twiml += '</Response>';

    // Log call
    const base44 = createClientFromRequest(req);
    await base44.asServiceRole.entities.CallLog.create({
      call_sid: callSid,
      from_number: from,
      to_number: Deno.env.get('TWILIO_PHONE_NUMBER'),
      call_type: 'inkommande',
      status: 'pågående'
    });

    return new Response(twiml, {
      headers: { 'Content-Type': 'text/xml' }
    });

  } catch (error) {
    console.error('Twilio voice handler error:', error);
    return new Response(
      '<?xml version="1.0" encoding="UTF-8"?><Response><Say>System error. Please try again.</Say></Response>',
      { headers: { 'Content-Type': 'text/xml' } }
    );
  }
});