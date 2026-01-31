import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const formData = await req.formData();
    const callSid = formData.get("CallSid");
    const fromNumber = formData.get("From");
    const toNumber = formData.get("To");
    const callerName = formData.get("CallerName") || null;

    // Create base44 client using service role for webhooks
    const base44 = createClientFromRequest(req);

    // Find business by Twilio phone number
    const businesses = await base44.asServiceRole.entities.Business.filter({
      twilio_phone_number: toNumber
    });

    if (businesses.length === 0) {
      return new Response(
        `<?xml version="1.0" encoding="UTF-8"?>
        <Response>
          <Say voice="Polly.Joanna">This number is not configured. Please contact support.</Say>
          <Hangup/>
        </Response>`,
        {
          status: 200,
          headers: { "Content-Type": "text/xml" }
        }
      );
    }

    const business = businesses[0];

    // Create call log
    const callLog = await base44.asServiceRole.entities.CallLog.create({
      business_id: business.id,
      call_sid: callSid,
      from_number: fromNumber,
      to_number: toNumber,
      call_type: "inkommande",
      status: "pågående"
    });

    // Build conversation endpoint
    const baseUrl = new URL(req.url).origin;
    const conversationUrl = `${baseUrl}/api/apps/${Deno.env.get("BASE44_APP_ID")}/agents/sofia_concierge/conversations`;

    // Start agent conversation
    const twimlResponse = `<?xml version="1.0" encoding="UTF-8"?>
    <Response>
      <Connect>
        <Stream url="${conversationUrl}">
          <Parameter name="callSid" value="${callSid}"/>
          <Parameter name="callLogId" value="${callLog.id}"/>
          <Parameter name="businessId" value="${business.id}"/>
        </Stream>
      </Connect>
    </Response>`;

    return new Response(twimlResponse, {
      status: 200,
      headers: { "Content-Type": "text/xml" }
    });

  } catch (error) {
    console.error("Twilio incoming call error:", error);
    
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Say voice="Polly.Joanna">We're experiencing technical difficulties. Please try again later.</Say>
        <Hangup/>
      </Response>`,
      {
        status: 200,
        headers: { "Content-Type": "text/xml" }
      }
    );
  }
});