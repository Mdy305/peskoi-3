import { createClientFromRequest } from 'npm:@base44/sdk@0.7.1';
import OpenAI from 'npm:openai@4.20.1';

/**
 * TWILIO CONVERSATION HANDLER - MED OPENAI + ELEVENLABS!
 * 
 * Detta är hjärtat av systemet - här sker den riktiga AI-konversationen.
 * 
 * FLOW:
 * 1. Ta emot vad kunden säger (från Twilio)
 * 2. Skicka till OpenAI GPT-4 för intelligent svar
 * 3. Konvertera GPT-4:s text till tal med ElevenLabs (Evelina)
 * 4. Returnera ljud till Twilio för uppspelning
 * 5. Loopa tills samtalet är klart eller bokning är gjord
 */

const openai = new OpenAI({
  apiKey: Deno.env.get("OPENAI_API_KEY"),
});

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // 1. Ta emot data från Twilio
    const formData = await req.formData();
    const speechResult = formData.get("SpeechResult");
    const callSid = formData.get("CallSid");
    const fromNumber = formData.get("From");
    
    // Hämta IDs från query parameters
    const url = new URL(req.url);
    const callLogId = url.searchParams.get("callLogId");
    const businessId = url.searchParams.get("businessId");

    console.log("💬 Konversation:", {
      callLogId,
      businessId,
      customerSaid: speechResult
    });

    if (!speechResult) {
      console.log("⚠️ Inget tal detekterat - avslutar");
      return new Response(
        `<?xml version="1.0" encoding="UTF-8"?>
        <Response>
          <Say language="sv-SE" voice="Polly.Astrid">Tack för att du ringde. Ha en bra dag!</Say>
          <Hangup/>
        </Response>`,
        { status: 200, headers: { "Content-Type": "text/xml" } }
      );
    }

    // 2. Hämta business och callLog
    const business = await base44.asServiceRole.entities.Business.get(businessId);
    const callLog = await base44.asServiceRole.entities.CallLog.get(callLogId);

    // Get SEO/Geo intelligence context
    let geoContext = {};
    try {
      const geoResponse = await base44.asServiceRole.functions.invoke('getGeoSEOContext', {});
      geoContext = geoResponse.data || {};
      console.log("🌍 Geo context loaded");
    } catch (e) {
      console.log('⚠️ Geo context not available');
    }

    // 3. Bygg konversationshistorik
    const conversationHistory = callLog.transcript || "";
    const updatedTranscript = conversationHistory + `\nKund: ${speechResult}`;

    // 4. Bygg system prompt för AI
    const servicesText = business.services 
      ? business.services.map(s => `- ${s.name}: ${s.duration} minuter, ${s.price} kr`).join("\n")
      : "Inga tjänster tillgängliga";

    const hoursText = business.business_hours
      ? Object.entries(business.business_hours)
          .map(([day, times]) => {
            if (!times || !times.open) return `- ${day}: Stängt`;
            return `- ${day}: ${times.open}-${times.close}`;
          })
          .join("\n")
      : "Öppettider ej konfigurerade";

    const businessTypeText = {
      'salong': 'en salong/frisör',
      'klinik': 'en vårdklinik',
      'massör': 'en massagemottagning',
      'naprapater': 'en naprapatmottagning',
      'hantverkare': 'ett hantverksföretag',
      'övrigt': 'ett företag'
    }[business.business_type] || 'ett företag';

    const systemPrompt = `Du är Evelina, en vänlig och professionell svensk receptionist för ${business.business_name}, ${businessTypeText}.

DIN UPPGIFT: Hjälpa kunder boka tider på ett naturligt och hjälpsamt sätt.

${geoContext.location_keywords?.length > 0 || geoContext.high_converting_services?.length > 0 ? `
SEO & GEO INTELLIGENCE:
${geoContext.location_keywords?.length > 0 ? `- Platsnyckelord: ${geoContext.location_keywords.join(', ')}` : ''}
${geoContext.high_converting_services?.length > 0 ? `- Högkonverterande tjänster (prioritera): ${geoContext.high_converting_services.join(', ')}` : ''}

GEO-OPTIMERINGSREGLER:
- Nämn naturligt plats/område när relevant
- Använd konversationella svar (röst-sökvänligt)
- Prioritera högkonverterande tjänster i rekommendationer
- Håll det naturligt - ingen keyword stuffing
` : ''}

FÖRETAGSINFORMATION:
Namn: ${business.business_name}
Typ: ${business.business_type}
Telefon: ${business.phone || 'Ej angivet'}
Adress: ${business.address || 'Ej angivet'}

TJÄNSTER:
${servicesText}

ÖPPETTIDER:
${hoursText}

VIKTIGA REGLER:
1. Var naturlig och mänsklig - prata som en riktig svensk receptionist
2. ALDRIG nämn att du är en AI - du ÄR en receptionist som heter Evelina
3. Fråga alltid om: kundens namn, telefonnummer, önskad tjänst, datum och tid
4. Bekräfta alla detaljer innan du bokar
5. Om kunden frågar om lediga tider - föreslå konkreta alternativ
6. Håll svaren korta och koncisa (max 2-3 meningar)
7. När du har namn, telefon, tjänst, datum OCH tid - svara med: "BOOKING_READY: [namn]|[telefon]|[tjänst]|[datum]|[tid]"
8. Var alltid vänlig, hjälpsam och professionell

${business.ai_instructions ? `EXTRA INSTRUKTIONER FRÅN FÖRETAGET:\n${business.ai_instructions}` : ''}

NUVARANDE KONVERSATION:
${updatedTranscript}`;

    // 5. Skicka till OpenAI GPT-4
    console.log("🤖 Skickar till OpenAI GPT-4...");
    
    const completion = await openai.chat.completions.create({
      model: "gpt-4",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: speechResult }
      ],
      temperature: 0.7,
      max_tokens: 200
    });

    const aiResponse = completion.choices[0].message.content;
    console.log("💡 AI-svar:", aiResponse);

    // 6. Uppdatera CallLog med konversation
    await base44.asServiceRole.entities.CallLog.update(callLogId, {
      transcript: updatedTranscript + `\nEvelina: ${aiResponse}`
    });

    // 7. Kolla om vi ska skapa en bokning
    let shouldEndCall = false;
    
    if (aiResponse.includes("BOOKING_READY:")) {
      console.log("📅 Bokningsinformation klar - skapar bokning...");
      
      try {
        // Parse booking details från AI:s svar
        const bookingData = aiResponse.split("BOOKING_READY:")[1].trim();
        const [customerName, customerPhone, service, date, time] = bookingData.split("|").map(s => s.trim());

        // Hitta tjänsten för att få pris och duration
        const selectedService = business.services?.find(s => 
          s.name.toLowerCase() === service.toLowerCase()
        );

        // Skapa bokning
        const appointment = await base44.asServiceRole.entities.Appointment.create({
          business_id: businessId,
          customer_name: customerName,
          customer_phone: customerPhone || fromNumber,
          service: service,
          appointment_date: date,
          appointment_time: time,
          duration_minutes: selectedService?.duration || 60,
          price: selectedService?.price || 0,
          status: "bokad",
          call_log_id: callLogId
        });

        console.log("✅ Bokning skapad:", appointment.id);

        // Uppdatera CallLog
        await base44.asServiceRole.entities.CallLog.update(callLogId, {
          outcome: "bokad",
          appointment_id: appointment.id,
          summary: `Bokning: ${customerName} - ${service} - ${date} ${time}`,
          status: "avslutad"
        });

        // Skicka bekräftelse (asynkront via annan function)
        try {
          await base44.asServiceRole.functions.invoke('sendBookingConfirmation', {
            appointmentId: appointment.id
          });
        } catch (confirmError) {
          console.error("⚠️ Kunde inte skicka bekräftelse:", confirmError);
        }

        shouldEndCall = true;
        
      } catch (bookingError) {
        console.error("❌ Fel vid bokning:", bookingError);
      }
    }

    // 8. Generera tal med ElevenLabs (Evelina)
    const cleanResponse = aiResponse.replace(/BOOKING_READY:.*$/g, '').trim();
    const finalResponse = shouldEndCall 
      ? `${cleanResponse} Din bokning är nu klar! Du kommer få en bekräftelse via SMS. Tack för att du ringde ${business.business_name}. Ha en trevlig dag!`
      : cleanResponse;

    console.log("🎙️ Genererar tal med ElevenLabs (Evelina)...");

    const elevenLabsResponse = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${Deno.env.get("ELEVENLABS_VOICE_ID")}`,
      {
        method: "POST",
        headers: {
          "Accept": "audio/mpeg",
          "Content-Type": "application/json",
          "xi-api-key": Deno.env.get("ELEVENLABS_API_KEY")
        },
        body: JSON.stringify({
          text: finalResponse,
          model_id: "eleven_multilingual_v2",
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
            style: 0.0,
            use_speaker_boost: true
          }
        })
      }
    );

    if (!elevenLabsResponse.ok) {
      throw new Error(`ElevenLabs API error: ${elevenLabsResponse.statusText}`);
    }

    // 9. Spara ljudfilen tillfälligt och få URL
    const audioBuffer = await elevenLabsResponse.arrayBuffer();
    
    // För Twilio måste vi ha en publik URL - använd Base44 file upload
    const audioBlob = new Blob([audioBuffer], { type: 'audio/mpeg' });
    const audioFile = new File([audioBlob], 'response.mp3', { type: 'audio/mpeg' });
    
    const { file_url } = await base44.asServiceRole.integrations.Core.UploadFile({ file: audioFile });
    
    console.log("✅ Ljud genererat och uppladdat:", file_url);

    // 10. Bygg conversation URL för nästa turn
    const conversationUrl = `${new URL(req.url).origin}/api/apps/${Deno.env.get("BASE44_APP_ID")}/functions/twilioConversation?callLogId=${callLogId}&businessId=${businessId}`;

    // 11. Returnera TwiML med ElevenLabs ljud
    const twimlResponse = shouldEndCall
      ? `<?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Play>${file_url}</Play>
        <Hangup/>
      </Response>`
      : `<?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Play>${file_url}</Play>
        <Gather input="speech" language="sv-SE" timeout="3" speechTimeout="auto" action="${conversationUrl}" method="POST">
          <Pause length="1"/>
        </Gather>
        <Say language="sv-SE" voice="Polly.Astrid">Tack för att du ringde. Ha en bra dag!</Say>
        <Hangup/>
      </Response>`;

    return new Response(twimlResponse, {
      status: 200,
      headers: { "Content-Type": "text/xml" }
    });

  } catch (error) {
    console.error("❌ Fel i twilioConversation:", error);
    
    return new Response(
      `<?xml version="1.0" encoding="UTF-8"?>
      <Response>
        <Say language="sv-SE" voice="Polly.Astrid">Tyvärr uppstod ett tekniskt fel. Ring gärna igen. Ha en bra dag!</Say>
        <Hangup/>
      </Response>`,
      {
        status: 200,
        headers: { "Content-Type": "text/xml" }
      }
    );
  }
});