import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const formData = await req.formData();
    const speechResult = formData.get('SpeechResult');
    const callSid = formData.get('CallSid');
    const from = formData.get('From');

    const base44 = createClientFromRequest(req);

    // Classify intent using brain
    const intentResult = await base44.asServiceRole.functions.invoke('brainIntentClassifier', {
      text: speechResult,
      customer_phone: from,
      channel: 'voice_call'
    });

    const intent = intentResult.data;
    let twiml = '<?xml version="1.0" encoding="UTF-8"?><Response>';

    // Route based on intent
    switch (intent.intent) {
      case 'book_appointment':
        if (intent.requires_live_availability) {
          twiml += `<Say voice="Polly.Joanna">${intent.suggested_response}</Say>`;
          twiml += '<Gather input="speech" timeout="5" action="/api/functions/twilioConfirmBooking">';
          twiml += '<Say>Please confirm yes or no.</Say>';
          twiml += '</Gather>';
        } else {
          twiml += `<Say voice="Polly.Joanna">Let me check availability. ${intent.suggested_response}</Say>`;
        }
        break;

      case 'business_info':
        twiml += `<Say voice="Polly.Joanna">${intent.suggested_response}</Say>`;
        break;

      default:
        twiml += '<Say voice="Polly.Joanna">I can help you book an appointment or answer questions about our services. What would you like?</Say>';
    }

    twiml += '</Response>';

    // Update call log
    await base44.asServiceRole.entities.CallLog.updateMany(
      { call_sid: callSid },
      { transcript: speechResult, summary: intent.reasoning }
    );

    return new Response(twiml, {
      headers: { 'Content-Type': 'text/xml' }
    });

  } catch (error) {
    console.error('Process intent error:', error);
    return new Response(
      '<?xml version="1.0" encoding="UTF-8"?><Response><Say>I\'m having trouble processing that. Please try again.</Say></Response>',
      { headers: { 'Content-Type': 'text/xml' } }
    );
  }
});