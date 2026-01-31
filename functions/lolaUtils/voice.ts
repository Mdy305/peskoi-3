
// LOLA™ Voice Synthesis with ElevenLabs & Twilio
import { Buffer } from "node:buffer";

// Environment variables should be accessed via Deno.env.get in Deno environment
const ELEVENLABS_API_KEY = Deno.env.get("ELEVENLABS_API_KEY");
const ELEVENLABS_VOICE_ID = Deno.env.get("ELEVENLABS_VOICE_ID") || 'iWIivJ9wIidpkfEnkEbTL';

/**
 * Convert LOLA's text response to natural speech
 */
export async function textToSpeech(text: string) {
    if (!ELEVENLABS_API_KEY) {
        console.warn('[Voice] ElevenLabs API key not configured');
        return null;
    }

    try {
        const response = await fetch(
            `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE_ID}`,
            {
                method: 'POST',
                headers: {
                    'Accept': 'audio/mpeg',
                    'Content-Type': 'application/json',
                    'xi-api-key': ELEVENLABS_API_KEY,
                },
                body: JSON.stringify({
                    text: cleanTextForSpeech(text),
                    model_id: 'eleven_turbo_v2', // Fastest, lowest latency
                    voice_settings: {
                        stability: 0.5,
                        similarity_boost: 0.75,
                        style: 0.5, // Conversational
                        use_speaker_boost: true
                    }
                })
            }
        );

        if (!response.ok) {
            throw new Error(`ElevenLabs API error: ${response.status}`);
        }

        const audioBuffer = await response.arrayBuffer();

        // Convert to base64 for easy transmission
        const base64Audio = Buffer.from(audioBuffer).toString('base64');

        return {
            audioUrl: `data:audio/mpeg;base64,${base64Audio}`,
            format: 'mp3',
            provider: 'elevenlabs'
        };
    } catch (error) {
        console.error('[Voice] Text-to-speech error:', error);
        return null;
    }
}

/**
 * Clean text for natural speech synthesis
 */
function cleanTextForSpeech(text: string) {
    return text
        // Remove URLs
        .replace(/https?:\/\/[^\s]+/g, 'Check your texts for the link')
        // Remove emojis
        .replace(/[\u{1F300}-\u{1F9FF}]/gu, '')
        // Clean up extra spaces
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Generate TwiML with LOLA's voice
 */
export function generateVoiceTwiML(text: string, options: any = {}) {
    const {
        continueGathering = true,
        hangup = false,
        sendSMS = null
    } = options;

    let twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="Polly.Joanna">${escapeXML(text)}</Say>`;

    if (sendSMS) {
        twiml += `
  <Sms>${escapeXML(sendSMS)}</Sms>`;
    }

    if (hangup) {
        twiml += `
  <Hangup/>`;
    } else if (continueGathering) {
        twiml += `
  <Gather input="speech" action="/api/phone" timeout="3" speechTimeout="auto">
    <Say></Say>
  </Gather>`;
    }

    twiml += `
</Response>`;

    return twiml;
}

function escapeXML(text: string) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
