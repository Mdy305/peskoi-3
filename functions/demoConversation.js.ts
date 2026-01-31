import { createClientFromRequest } from 'npm:@base44/sdk@0.7.1';
import OpenAI from 'npm:openai@4.20.1';

/**
 * DEMO CONVERSATION HANDLER
 * 
 * Hanterar demo-konversationer med Evelina i appen.
 * Använder OpenAI för intelligent svar och ElevenLabs för röst.
 */

const openai = new OpenAI({
  apiKey: Deno.env.get("OPENAI_API_KEY"),
});

// Dynamisk välkomsthälsning baserat på företagstyp
function getGreeting(businessName, businessType) {
  const greetings = {
    'salong': `Hej! Du har kommit till ${businessName}. Mitt namn är Evelina och jag hjälper er boka tid. Vad skulle du vilja göra idag?`,
    'klinik': `Hej och välkommen till ${businessName}. Jag heter Evelina och hjälper er med tidsbokning. Hur kan jag hjälpa dig?`,
    'massör': `Hej! Tack för att du kontaktar ${businessName}. Jag heter Evelina och tar hand om bokningar. Vad kan jag hjälpa dig med?`,
    'naprapater': `Hej! Tack för att du kontaktar ${businessName}. Jag heter Evelina och tar hand om bokningar. Vad kan jag hjälpa dig med?`,
    'hantverkare': `Hej! Du har kommit till ${businessName}. Jag heter Evelina och hjälper er boka tider. Vad behöver du hjälp med?`,
    'övrigt': `Hej! Välkommen till ${businessName}. Jag heter Evelina och hjälper er med bokningar. Hur kan jag hjälpa dig idag?`
  };
  
  return greetings[businessType] || greetings['övrigt'];
}

Deno.serve(async (req) => {
  console.log("🎤 demoConversation startad");
  
  try {
    // Initiera Base44 client från request (använder user auth)
    const base44 = createClientFromRequest(req);

    // Ta emot användarens text
    const { userMessage, conversationHistory = [] } = await req.json();

    console.log("💬 Användare säger:", userMessage);

    // Hämta företagsinfo (fallback till demo-data om inget finns)
    let businesses = [];
    try {
      businesses = await base44.entities.Business.list();
    } catch (e) {
      console.log("⚠️ Kunde inte hämta business, använder demo-data");
    }

    const business = businesses[0] || {
      business_name: "Demo Salong",
      business_type: "salong",
      services: [
        { name: "Klippning", duration: 45, price: 450 },
        { name: "Färgning", duration: 120, price: 1100 }
      ],
      business_hours: {
        monday: { open: "09:00", close: "17:00" },
        tuesday: { open: "09:00", close: "17:00" },
        wednesday: { open: "09:00", close: "17:00" },
        thursday: { open: "09:00", close: "17:00" },
        friday: { open: "09:00", close: "16:00" },
        saturday: { open: "10:00", close: "14:00" },
        sunday: { open: null, close: null }
      }
    };

    // Bygg system prompt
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

FÖRETAGSINFORMATION:
Namn: ${business.business_name}
Typ: ${business.business_type}

TJÄNSTER:
${servicesText}

ÖPPETTIDER:
${hoursText}

VIKTIGA REGLER:
1. Var naturlig, vänlig och professionell - prata som en riktig svensk receptionist
2. ALDRIG nämn att du är en AI - du ÄR en receptionist
3. Fråga om kundens namn, telefonnummer, önskad tjänst, datum och tid
4. Bekräfta alla detaljer innan du "bokar"
5. Håll svaren korta och koncisa (max 2-3 meningar)
6. Ge exempel på lediga tider om kunden frågar
7. Om det är första meddelandet ("Hej!"), använd denna exakta hälsning: "${getGreeting(business.business_name, business.business_type)}"
8. Var alltid hjälpsam och trevlig - du representerar företaget

${business.ai_instructions ? `EXTRA INSTRUKTIONER FRÅN FÖRETAGET:\n${business.ai_instructions}` : ''}

KONVERSATIONSHISTORIK:
${conversationHistory.map(m => `${m.speaker}: ${m.text}`).join("\n")}`;

    // Skicka till OpenAI
    console.log("🤖 Skickar till OpenAI...");
    
    const completion = await openai.chat.completions.create({
      model: "gpt-4",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage }
      ],
      temperature: 0.7,
      max_tokens: 150
    });

    const aiResponse = completion.choices[0].message.content;
    console.log("💡 AI-svar:", aiResponse);

    // Generera tal med ElevenLabs
    console.log("🎙️ Genererar tal med ElevenLabs...");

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
          text: aiResponse,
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
      const errorText = await elevenLabsResponse.text();
      console.error("❌ ElevenLabs error:", errorText);
      throw new Error(`ElevenLabs API error: ${elevenLabsResponse.statusText}`);
    }

    // Konvertera ljud till base64
    const audioBuffer = await elevenLabsResponse.arrayBuffer();
    const audioBase64 = btoa(String.fromCharCode(...new Uint8Array(audioBuffer)));
    
    console.log("✅ Ljud genererat! Length:", audioBase64.length);

    return Response.json({
      text: aiResponse,
      audio: audioBase64
    });

  } catch (error) {
    console.error("❌ Fel i demoConversation:", error);
    console.error("Error stack:", error.stack);
    
    return Response.json({
      error: error.message,
      text: "Ursäkta, det uppstod ett tekniskt fel. Försök igen!"
    }, { status: 500 });
  }
});