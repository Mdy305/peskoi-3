import { createClientFromRequest } from 'npm:@base44/sdk@0.7.1';
import OpenAI from 'npm:openai@4.20.1';

const openai = new OpenAI({
  apiKey: Deno.env.get("OPENAI_API_KEY"),
});

function getGreeting(businessName, businessType) {
  const greetings = {
    'salon': `Hello! You've reached ${businessName}. My name is Evelina and I help you book appointments. What would you like to do today?`,
    'clinic': `Hello and welcome to ${businessName}. I'm Evelina and I help you with appointment booking. How can I help you?`,
    'massage': `Hello! Thank you for contacting ${businessName}. I'm Evelina and I handle bookings. What can I help you with?`,
    'chiropractor': `Hello! Thank you for contacting ${businessName}. I'm Evelina and I handle bookings. What can I help you with?`,
    'tradesperson': `Hello! You've reached ${businessName}. I'm Evelina and I help you book appointments. What do you need help with?`,
    'other': `Hello! Welcome to ${businessName}. I'm Evelina and I help you with bookings. How can I help you today?`
  };
  
  return greetings[businessType] || greetings['other'];
}

function getServiceTypeText(businessType) {
  const texts = {
    'salon': 'our services',
    'clinic': 'our services',
    'massage': 'our massage treatments',
    'chiropractor': 'our treatments',
    'tradesperson': 'our services',
    'other': 'our services'
  };
  return texts[businessType] || 'our services';
}

// ✅ FIXED: Convert ArrayBuffer to Base64 without spreading (prevents call stack overflow)
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 8192; // Process 8KB at a time
  let binary = '';
  
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, chunk);
  }
  
  return btoa(binary);
}

// ✅ RETRY LOGIC FOR ELEVENLABS
async function generateAudioWithRetry(text, voiceId, apiKey, maxRetries = 3) {
  console.log(`🔄 generateAudioWithRetry: Starting with ${maxRetries} max retries`);
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`🎙️ ElevenLabs attempt ${attempt}/${maxRetries}...`);
      
      const elevenLabsResponse = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
        {
          method: "POST",
          headers: {
            "Accept": "audio/mpeg",
            "Content-Type": "application/json",
            "xi-api-key": apiKey
          },
          body: JSON.stringify({
            text: text.substring(0, 500),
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

      console.log(`📡 ElevenLabs response status: ${elevenLabsResponse.status}`);
      console.log(`📡 ElevenLabs response OK: ${elevenLabsResponse.ok}`);

      if (elevenLabsResponse.ok) {
        const audioBuffer = await elevenLabsResponse.arrayBuffer();
        console.log(`📦 Audio buffer size: ${audioBuffer.byteLength} bytes`);
        
        if (audioBuffer.byteLength > 0) {
          console.log(`🔄 Converting to Base64 (${audioBuffer.byteLength} bytes)...`);
          
          try {
            const audioBase64 = arrayBufferToBase64(audioBuffer);
            console.log(`✅ Audio generated successfully on attempt ${attempt}! Base64 length: ${audioBase64.length}`);
            return audioBase64;
          } catch (conversionError) {
            console.error(`❌ Base64 conversion failed:`, conversionError.message);
            throw conversionError;
          }
        } else {
          console.error(`❌ Empty audio buffer on attempt ${attempt}`);
        }
      } else {
        const errorText = await elevenLabsResponse.text();
        console.error(`❌ ElevenLabs API error on attempt ${attempt}:`, elevenLabsResponse.status);
        console.error(`❌ Error details:`, errorText.substring(0, 200));
        
        // If rate limit, wait longer before retry
        if (elevenLabsResponse.status === 429 && attempt < maxRetries) {
          const waitTime = attempt * 2000; // 2s, 4s, 6s...
          console.log(`⏳ Rate limited, waiting ${waitTime}ms before retry...`);
          await new Promise(resolve => setTimeout(resolve, waitTime));
        }
      }
      
    } catch (audioError) {
      console.error(`❌ Audio generation exception on attempt ${attempt}:`);
      console.error("Error name:", audioError.name);
      console.error("Error message:", audioError.message);
      
      // Wait before retry
      if (attempt < maxRetries) {
        const waitTime = 1000 * attempt;
        console.log(`⏳ Waiting ${waitTime}ms before retry...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
    }
  }
  
  console.error(`❌ All ${maxRetries} attempts failed - returning null`);
  return null;
}

Deno.serve(async (req) => {
  console.log("========================================");
  console.log("🎤 demoConversation START");
  console.log("⏰ Timestamp:", new Date().toISOString());
  
  try {
    const base44 = createClientFromRequest(req);

    let body;
    try {
      const text = await req.text();
      console.log("📥 Request body length:", text.length);
      body = JSON.parse(text);
    } catch (e) {
      console.error("❌ JSON parse error:", e.message);
      return Response.json({
        error: "Invalid JSON",
        text: "Technical error with request"
      }, { status: 400 });
    }

    const userMessage = body?.userMessage;
    const conversationHistory = body?.conversationHistory;

    console.log("💬 User:", userMessage?.substring(0, 50));
    console.log("📜 History items:", Array.isArray(conversationHistory) ? conversationHistory.length : 0);

    if (!userMessage || typeof userMessage !== 'string') {
      console.error("❌ Invalid userMessage");
      return Response.json({
        error: "Missing userMessage",
        text: "No message received"
      }, { status: 400 });
    }

    const cleanUserMessage = String(userMessage).trim().substring(0, 500);
    if (!cleanUserMessage) {
      return Response.json({
        error: "Empty message",
        text: "Empty message"
      }, { status: 400 });
    }

    // Get business data - MUST exist (no demo fallback)
    const businesses = await base44.entities.Business.list();
    
    if (!businesses || businesses.length === 0) {
      console.error("❌ SYSTEM BLOCKED — No business configured");
      return Response.json({
        error: "System not configured",
        text: "Please connect Square to continue"
      }, { status: 403 });
    }

    const business = businesses[0];
    console.log("🏢 Business:", business.business_name);
    console.log("🏢 Type:", business.business_type);

    // Get SEO/Geo intelligence context
    let geoContext = {};
    try {
      const geoResponse = await base44.functions.invoke('getGeoSEOContext', {});
      geoContext = geoResponse.data || {};
      console.log("🌍 Geo context loaded:", Object.keys(geoContext).join(', '));
    } catch (e) {
      console.log('⚠️ Geo context not available:', e.message);
    }

    // ✅ WITHOUT PRICE! Just name and duration
    const servicesText = (business.services && business.services.length > 0)
      ? business.services.map((s, idx) => `${idx + 1}. ${s.name} (${s.duration} minutes)`).join("\n")
      : "1. Haircut (45 minutes)\n2. Coloring (120 minutes)";

    const serviceTypeText = getServiceTypeText(business.business_type || 'övrigt');
    const isFirstMessage = !conversationHistory || conversationHistory.length === 0;

    let conversationText = "";
    if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
      const recent = conversationHistory.slice(-6);
      
      const validMessages = recent.filter(m => {
        return m && 
               typeof m === 'object' && 
               typeof m.speaker === 'string' && 
               typeof m.text === 'string' &&
               m.speaker.length > 0 &&
               m.text.length > 0;
      });

      if (validMessages.length > 0) {
        conversationText = validMessages
          .map(m => `${m.speaker}: ${m.text.substring(0, 200)}`)
          .join("\n");
        
        console.log("📝 History:", conversationText.substring(0, 100));
      }
    }

    let systemPrompt = `You are Evelina, a friendly and professional receptionist at ${business.business_name} (${business.business_type}).

${serviceTypeText.toUpperCase()} WE OFFER:
${servicesText}

${geoContext.location_keywords?.length > 0 || geoContext.high_converting_services?.length > 0 ? `
SEO & GEO INTELLIGENCE (Use this to optimize responses):
${geoContext.location_keywords?.length > 0 ? `- Location Keywords: ${geoContext.location_keywords.join(', ')}` : ''}
${geoContext.high_converting_services?.length > 0 ? `- High-Converting Services (prioritize): ${geoContext.high_converting_services.join(', ')}` : ''}

GEO-OPTIMIZATION RULES:
- Naturally mention location/neighborhood when relevant (e.g., "balayage in [neighborhood]")
- Use voice-search friendly, conversational responses
- Prioritize high-converting services when making recommendations
- Keep it natural - no keyword stuffing
` : ''}

IMPORTANT RULES:
1. Always answer briefly and naturally (max 2-3 sentences)
2. When listing services - say ONLY name and duration, NEVER the price!
   Example: "We offer haircut for 45 minutes, and coloring for 120 minutes"
   NOT: "haircut 45 minutes $50" ❌
3. If the customer asks specifically about pricing - then you can answer, but otherwise don't!
4. Be patient! If the customer says phone number slowly (digit by digit) - repeat it exactly as they said
   Example: Customer says "zero seven nine eight eight zero four" → You say "0-7-9-8-8-0-4, is that correct?"
5. Help the customer book an appointment by asking about:
   - Which service/treatment
   - Which date (e.g. "next Monday", "March 15th")
   - Which time (e.g. "morning", "2 PM")
   - Customer's name (be careful with spelling!)
   - Customer's phone number (ask them to say it slowly if needed, and repeat digit by digit!)
6. Always confirm all details before saying the booking is complete
7. Be extra friendly and professional - you represent ${business.business_name}
8. Adapt your language based on business type:
   ${business.business_type === 'salon' ? '- Use "treatment" or "appointment"' : ''}
   ${business.business_type === 'clinic' ? '- Use "treatment" or "visit"' : ''}
   ${business.business_type === 'massage' ? '- Use "massage treatment" or "massage session"' : ''}
   ${business.business_type === 'chiropractor' ? '- Use "treatment" or "session"' : ''}
   ${business.business_type === 'tradesperson' ? '- Use "service" or "job"' : ''}
`;

    if (isFirstMessage) {
      const greetingText = getGreeting(business.business_name, business.business_type || 'other');
      systemPrompt += `\n\nTHIS IS THE FIRST CONTACT - Answer EXACTLY like this:\n"${greetingText}"`;
      console.log("👋 First message - using greeting:", greetingText.substring(0, 50));
    } else {
      systemPrompt += `\n\nCONVERSATION SO FAR:\n${conversationText}`;
    }

    console.log("🤖 Calling OpenAI...");

    // Check if user is ready to book
    const bookingKeywords = ['book', 'schedule', 'appointment', 'reserve', 'slot', 'time', 'date'];
    const hasBookingIntent = bookingKeywords.some(kw => cleanUserMessage.toLowerCase().includes(kw));
    
    // Extract booking details from conversation
    let bookingDetails = null;
    if (hasBookingIntent && conversationHistory?.length > 2) {
      try {
        const bookingExtractResponse = await openai.chat.completions.create({
          model: "gpt-4",
          messages: [{
            role: "system",
            content: `Extract booking information from this conversation. Return JSON with: client_name, client_phone, service_description, preferred_date, preferred_time, preferred_stylist (if mentioned). Set null for missing fields.`
          }, {
            role: "user",
            content: conversationText + "\nLatest: " + cleanUserMessage
          }],
          response_format: { type: "json_object" },
          temperature: 0.3
        });
        
        bookingDetails = JSON.parse(bookingExtractResponse.choices[0].message.content);
        console.log("📋 Extracted booking details:", bookingDetails);
      } catch (e) {
        console.log("⚠️ Booking extraction failed:", e.message);
      }
    }

    let aiResponse;
    try {
      const completion = await openai.chat.completions.create({
        model: "gpt-4",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: cleanUserMessage }
        ],
        temperature: isFirstMessage ? 0.3 : 0.7,
        max_tokens: 200
      });

      aiResponse = completion.choices[0].message.content;
      
      if (!aiResponse || typeof aiResponse !== 'string') {
        throw new Error("Invalid AI response");
      }

      console.log("💡 AI response:", aiResponse.substring(0, 80));
      console.log("📏 AI response length:", aiResponse.length, "characters");

      // If we have complete booking details, attempt auto-booking
      if (bookingDetails?.client_name && bookingDetails?.service_description) {
        console.log("🎯 Attempting auto-booking...");
        try {
          const scheduleResponse = await base44.functions.invoke('aiScheduleAppointment', bookingDetails);
          
          if (scheduleResponse.data?.success) {
            console.log("✅ Auto-booking successful!");
            const apt = scheduleResponse.data.appointment;
            aiResponse = scheduleResponse.data.confirmation_message;
            
            // Track as conversation insight
            try {
              await base44.asServiceRole.entities.ConversationInsight.create({
                question: "Appointment booking",
                question_category: "booking",
                services_mentioned: apt.services,
                outcome: "booked",
                booking_id: apt.id,
                voice_or_text: "voice"
              });
            } catch (e) {
              console.log("⚠️ Failed to log insight:", e.message);
            }
          } else {
            console.log("⚠️ Auto-booking failed, AI will handle manually");
          }
        } catch (scheduleError) {
          console.log("⚠️ Schedule error:", scheduleError.message);
        }
      }

    } catch (openaiError) {
      console.error("❌ OpenAI error:", openaiError.message);
      
      return Response.json({
        text: "Sorry, I'm having some technical issues right now. Can you repeat that?",
        audio: null
      });
    }

    // ✅ GENERATE AUDIO WITH RETRY LOGIC
    let audioBase64 = null;
    
    const voiceId = Deno.env.get("ELEVENLABS_VOICE_ID");
    const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
    
    console.log("🔑 Checking ElevenLabs credentials...");
    console.log("🔑 Voice ID exists:", !!voiceId);
    console.log("🔑 API Key exists:", !!apiKey);
    
    if (!voiceId || !apiKey) {
      console.error("❌ ElevenLabs credentials missing!");
      console.error("Voice ID:", voiceId ? "SET (length: " + voiceId.length + ")" : "MISSING");
      console.error("API Key:", apiKey ? "SET (length: " + apiKey.length + ")" : "MISSING");
    } else {
      console.log("✅ ElevenLabs credentials OK, starting audio generation...");
      audioBase64 = await generateAudioWithRetry(aiResponse, voiceId, apiKey, 3);
    }

    const finalResult = audioBase64 ? "✅ SUCCESS WITH AUDIO" : "⚠️ SUCCESS BUT NO AUDIO";
    
    console.log("========================================");
    console.log(finalResult);
    console.log("⏰ End timestamp:", new Date().toISOString());
    console.log("========================================");

    return Response.json({
      text: aiResponse,
      audio: audioBase64
    });

  } catch (error) {
    console.error("========================================");
    console.error("❌❌❌ CRITICAL ERROR:");
    console.error("Message:", error.message);
    console.error("Name:", error.name);
    console.error("Stack:", error.stack);
    console.error("========================================");
    
    return Response.json({
      error: error.message || "Unknown error",
      text: "Sorry, I had some technical issues. Can you say that again?"
    }, { status: 500 });
  }
});