import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Generate emotionally-aware SSML for voice responses
export function generateEmotionalSSML(text, emotionalContext, voicePersona) {
  const { emotion, intensity = 'medium', scenario } = emotionalContext;
  const { base_style, empathy_level, speaking_rate, pitch, enable_emotional_adaptation } = voicePersona;

  if (!enable_emotional_adaptation) {
    return simpleSSML(text, speaking_rate, pitch);
  }

  // Rate adjustments based on emotion
  const rateMap = {
    complaint: 'slow',
    frustrated: 'slow',
    rushed: 'fast',
    excited: 'medium-fast',
    vip_booking: 'medium',
    default: speaking_rate
  };

  // Pitch adjustments for emotional expression
  const pitchMap = {
    complaint: 'low',
    frustrated: 'low',
    excited: 'high',
    vip_booking: 'medium',
    default: pitch
  };

  // Emphasis patterns
  const emphasisMap = {
    complaint: 'strong',
    vip_booking: 'moderate',
    excited: 'strong',
    default: 'none'
  };

  const rate = rateMap[scenario] || rateMap.default;
  const voicePitch = pitchMap[scenario] || pitchMap.default;
  const emphasis = emphasisMap[scenario] || emphasisMap.default;

  // Build SSML with emotional prosody
  let ssml = '<speak>';

  // Apply empathy phrases for sensitive scenarios
  if ((scenario === 'complaint' || emotion === 'frustrated') && empathy_level !== 'minimal') {
    const empathyPhrases = {
      minimal: '',
      moderate: '<prosody rate="slow" pitch="-5%">I understand. </prosody>',
      high: '<prosody rate="slow" pitch="-5%">I completely understand, and I sincerely apologize. </prosody>'
    };
    ssml += empathyPhrases[empathy_level];
  }

  // Apply excitement for VIP scenarios
  if (scenario === 'vip_booking' && base_style === 'luxury') {
    ssml += '<prosody rate="medium" pitch="+5%">Wonderful! </prosody>';
  }

  // Main content with prosody
  const rateValue = {
    slow: '85%',
    medium: '100%',
    fast: '115%',
    'medium-fast': '110%'
  }[rate] || '100%';

  const pitchValue = {
    low: '-10%',
    medium: '0%',
    high: '+10%'
  }[voicePitch] || '0%';

  ssml += `<prosody rate="${rateValue}" pitch="${pitchValue}">`;

  // Add emphasis to key phrases if needed
  if (emphasis !== 'none') {
    const emphasized = text.replace(
      /(confirming|wonderful|absolutely|priority)/gi,
      `<emphasis level="${emphasis}">$1</emphasis>`
    );
    ssml += emphasized;
  } else {
    ssml += text;
  }

  ssml += '</prosody>';

  // Add pauses for natural flow in sensitive scenarios
  if (scenario === 'complaint' && empathy_level === 'high') {
    ssml = ssml.replace(/\. /g, '. <break time="500ms"/> ');
  }

  ssml += '</speak>';
  return ssml;
}

function simpleSSML(text, rate, pitch) {
  const rateValue = {
    slow: '85%',
    medium: '100%',
    fast: '115%'
  }[rate] || '100%';

  const pitchValue = {
    low: '-10%',
    medium: '0%',
    high: '+10%'
  }[pitch] || '0%';

  return `<speak><prosody rate="${rateValue}" pitch="${pitchValue}">${text}</prosody></speak>`;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { text, emotional_context, business_id } = await req.json();

    if (!text) {
      return Response.json({ error: 'text required' }, { status: 400 });
    }

    // Fetch business voice settings
    const businesses = await base44.asServiceRole.entities.Business.list();
    const business = businesses[0];
    const voicePersona = business?.voice_persona || {
      base_style: 'professional',
      empathy_level: 'moderate',
      speaking_rate: 'medium',
      pitch: 'medium',
      enable_emotional_adaptation: true
    };

    const ssml = generateEmotionalSSML(text, emotional_context || {}, voicePersona);

    return Response.json({
      success: true,
      ssml: ssml,
      plain_text: text
    });

  } catch (error) {
    console.error('Emotional SSML generation error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});