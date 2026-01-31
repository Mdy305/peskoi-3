/**
 * SUPER-ENKEL TEST FÖR TWILIO WEBHOOK
 * 
 * Denna funktion gör INGENTING annat än att logga och returnera ett enkelt svar.
 * Om denna inte fungerar = Twilio når inte Base44 överhuvudtaget!
 */

Deno.serve(async (req) => {
  console.log("🎯 TWILIO TEST FUNKTION KÖRS!");
  console.log("📞 Request method:", req.method);
  console.log("📞 Request URL:", req.url);
  
  try {
    // Försök läsa formData från Twilio
    const formData = await req.formData();
    const callSid = formData.get("CallSid");
    const fromNumber = formData.get("From");
    const toNumber = formData.get("To");
    
    console.log("✅ Data mottagen från Twilio:", {
      callSid,
      from: fromNumber,
      to: toNumber
    });
    
  } catch (error) {
    console.error("❌ Kunde inte läsa formData:", error.message);
  }
  
  // Returnera ett enkelt TwiML-svar
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
  <Response>
    <Say language="sv-SE" voice="Polly.Astrid">Hej! Detta är en test av webhook-funktionen. Om du hör detta meddelande fungerar webhooks!</Say>
    <Hangup/>
  </Response>`;
  
  console.log("📤 Skickar TwiML-svar till Twilio");
  
  return new Response(twiml, {
    status: 200,
    headers: { "Content-Type": "text/xml" }
  });
});