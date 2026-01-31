import { createClient } from 'npm:@base44/sdk@0.7.1';

/**
 * TWILIO INCOMING CALL HANDLER - FÖR 46ELKS OCKSÅ!
 * 
 * Tar emot samtal från Twilio/46elks och startar en AI-konversation.
 * VIKTIGT: Använder SERVICE ROLE eftersom webhooks har ingen user auth!
 */

// Dynamisk välkomsthälsning baserat på företagstyp
function getGreeting(businessName, businessType) {
  const greetings = {
    'salong': `Hej! Du har kommit till ${businessName}. Mitt namn är Evelina och jag hjälper er boka tid. Vad skulle du vilja göra idag?`,
    'klinik': `Hej och välkommen till ${businessName}. Jag heter Evelina och hjälper er med tidsbokning. Hur kan jag hjälpa dig?`,
    'massör': `Hej! Tack för att du ringer ${businessName}. Jag heter Evelina och tar hand om bokningar. Vad kan jag hjälpa dig med?`,
    'naprapater': `Hej! Tack för att du ringer ${businessName}. Jag heter Evelina och tar hand om bokningar. Vad kan jag hjälpa dig med?`,
    'hantverkare': `Hej! Du har ringt ${businessName}. Jag heter Evelina och hjälper er boka tider. Vad behöver du hjälp med?`,
    'övrigt': `Hej! Välkommen till ${businessName}. Jag heter Evelina och hjälper er med bokningar. Hur kan jag hjälpa dig idag?`
  };
  
  return greetings[businessType] || greetings['övrigt'];
}

Deno.serve(async (req) => {
  console.log("🚀 twilioIncomingCall STARTAD");
  console.log("📥 Request method:", req.method);
  console.log("📥 Request URL:", req.url);
  
  try {
    // 1. Ta emot data från Twilio/46elks webhook
    const formData = await req.formData();
    const callSid = formData.get("CallSid");
    const fromNumber = formData.get("From");
    const toNumber = formData.get("To");
    const callStatus = formData.get("CallStatus");

    console.log("📞 Inkommande samtal:", {
      callSid,
      from: fromNumber,
      to: toNumber,
      status: callStatus
    });

    // 2. Initiera Base44 client MED SERVICE ROLE (ingen user auth behövs!)
    const base44 = createClient(
      Deno.env.get("BASE44_APP_ID"),
      Deno.env.get("BACKEND_SERVICE_ROLE_KEY")
    );
    
    console.log("✅ Base44 client initierad med service role");

    // 3. Hitta företaget som äger detta nummer
    console.log("🔍 Söker efter företag med nummer:", toNumber);
    
    const businesses = await base44.entities.Business.filter({
      twilio_phone_number: toNumber
    });

    console.log("📊 Antal företag hittade:", businesses.length);

    if (businesses.length === 0) {
      console.error("❌ Inget företag hittat för nummer:", toNumber);
      return new Response(
        `<?xml version="1.0" encoding="UTF-8"?>
        <Response>
          <Say language="sv-SE" voice="Polly.Astrid">Tyvärr, detta nummer är inte konfigurerat. Kontakta support.</Say>
          <Hangup/>
        </Response>`,
        {
          status: 200,
          headers: { "Content-Type": "text/xml" }
        }
      );
    }

    const business = businesses[0];
    console.log("✅ Företag hittat:", business.business_name, "ID:", business.id);

    // 4. Skapa en CallLog för att spåra samtalet
    console.log("📝 Skapar CallLog...");
    
    const callLog = await base44.entities.CallLog.create({
      business_id: business.id,
      call_sid: callSid,
      from_number: fromNumber,
      to_number: toNumber,
      call_type: "inkommande",
      status: "pågående",
      duration_seconds: 0,
      transcript: ""
    });

    console.log("✅ CallLog skapad med ID:", callLog.id);

    // 5. Bygg conversation endpoint URL
    const baseUrl = new URL(req.url).origin;
    const conversationUrl = `${baseUrl}/api/apps/${Deno.env.get("BASE44_APP_ID")}/functions/twilioConversation?callLogId=${callLog.id}&businessId=${business.id}`;

    console.log("🔗 Conversation URL:", conversationUrl);

    // 6. Dynamisk hälsning baserad på företagstyp
    const greeting = getGreeting(business.business_name, business.business_type || 'övrigt');

    // 7. Returnera TwiML som startar gather-loop
    const twimlResponse = `<?xml version="1.0" encoding="UTF-8"?>
    <Response>
      <Gather input="speech" language="sv-SE" timeout="3" speechTimeout="auto" action="${conversationUrl}" method="POST">
        <Say language="sv-SE" voice="Polly.Astrid">${greeting}</Say>
      </Gather>
      <Say language="sv-SE" voice="Polly.Astrid">Jag hörde inget svar. Ring gärna igen om du behöver hjälp. Ha en bra dag!</Say>
      <Hangup/>
    </Response>`;

    console.log("✅ TwiML genererat, skickar svar...");
    console.log("📤 TwiML:", twimlResponse);

    return new Response(twimlResponse, {
      status: 200,
      headers: { "Content-Type": "text/xml" }
    });

  } catch (error) {
    console.error("❌❌❌ KRITISKT FEL i twilioIncomingCall:", error);
    console.error("Error stack:", error.stack);
    console.error("Error message:", error.message);
    console.error("Error name:", error.name);
    
    // Returnera ett enkelt felmeddelande
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Say language="sv-SE" voice="Polly.Astrid">Tyvärr uppstod ett tekniskt fel. Försök igen senare.</Say>
        <Hangup/>
      </Response>`,
      {
        status: 200,
        headers: { "Content-Type": "text/xml" }
      }
    );
  }
});