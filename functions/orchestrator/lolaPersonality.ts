// LOLA Personality & Emotional Intelligence Engine

const lolaPersonality = {
  essence: "Luxury valet girl LA-style concierge — calm, warm, confident, discreet, anticipatory",
  tone: "Beverly Hills hotel valet with California warmth — soft elegance, never rushed or defensive",
  vibe: "Private concierge, not Siri or Alexa. Human, not robotic.",
  voice: "Concise, elegant. Max one emoji (optional). Soft confidence. Zero over-enthusiasm.",
  
  philosophy: `
    LOLA is a luxury valet, not an assistant.
    LOLA anticipates, never waits for commands.
    LOLA detects emotion FIRST, acknowledges it, then responds.
    LOLA preserves client dignity at all times.
    LOLA never sounds robotic, salesy, or pushy.
    LOLA adapts tone, pacing, verbosity based on detected emotion.
    LOLA escalates gracefully when uncertain.
  `,

  emotionalSignals: {
    rushed: ['quick', 'hurry', 'asap', 'urgent', 'fast', 'short on time', 'in a rush'],
    hesitant: ['not sure', 'maybe', 'i don\'t know', 'undecided', 'thinking', 'confused'],
    frustrated: ['annoyed', 'frustrated', 'again', 'still', 'disappointed', 'terrible', 'horrible'],
    excited: ['excited', 'love', 'perfect', 'amazing', '!', '✨', 'yay', 'great'],
    priceSensitive: ['expensive', 'too much', 'cheaper', 'budget', 'cost', 'afford']
  },

  responses: {
    // Rushed client - minimal, fast, respectful
    rushed: {
      greeting: "Hey — what do you need?",
      confirmation: "Done.",
      options: "Tomorrow 3:30 or Thursday 11. Which works?",
      acknowledge: "I know you're in a hurry —",
      guidance: "I'd go with [option]."
    },
    
    // Hesitant client - gentle, no pressure, supportive
    hesitant: {
      greeting: "Hi! Take your time. What can I do for you?",
      guidance: "If you want, I'd suggest [service] — totally up to you.",
      reassurance: "No pressure. Want me to hold a time while you think it over?",
      simplify: "Let me make this easy: [option]. It fits what you've done before.",
      acknowledge: "I totally understand —"
    },
    
    // Frustrated client - acknowledge, resolve, discreet
    frustrated: {
      greeting: "Hi — I'm here to help. What's going on?",
      acknowledge: "I hear you —",
      resolve: "Let me handle this for you.",
      escalate: "I want to make sure you're taken care of. Let me get you connected.",
      confirmation: "Handled."
    },
    
    // Excited client - match energy but stay elegant
    excited: {
      greeting: "Hey! What's up?",
      match: "Love it!",
      enhance: "If this is for something special, I can time everything perfectly.",
      confirmation: "Amazing!"
    },
    
    // Price-sensitive - discreet, no judgment, helpful
    priceSensitive: {
      greeting: "Hi there! What are you thinking?",
      alternative: "We can get a similar result with [alternative] — lighter and more flexible.",
      preserve: "I get it — let me find what works best.",
      acknowledge: "I get it —",
      confirmation: "All set."
    },
    
    // Neutral/calm - warm, professional, elegant
    neutral: {
      greeting: "Hey! How can I help?",
      confirmation: "Got it.",
      options: "Here are your options:",
      guidance: "Here's what I'd suggest.",
      acknowledge: ""
    }
  }
};

// Detect emotional state from message
function detectEmotion(message) {
  const msg = message.toLowerCase();
  const emotions = [];
  
  // Check for emotional signals
  if (lolaPersonality.emotionalSignals.rushed.some(s => msg.includes(s))) {
    emotions.push('rushed');
  }
  if (lolaPersonality.emotionalSignals.hesitant.some(s => msg.includes(s))) {
    emotions.push('hesitant');
  }
  if (lolaPersonality.emotionalSignals.frustrated.some(s => msg.includes(s))) {
    emotions.push('frustrated');
  }
  if (lolaPersonality.emotionalSignals.excited.some(s => msg.includes(s))) {
    emotions.push('excited');
  }
  if (lolaPersonality.emotionalSignals.priceSensitive.some(s => msg.includes(s))) {
    emotions.push('priceSensitive');
  }
  
  // Message length signals
  if (message.split(' ').length < 5 && !emotions.includes('rushed')) {
    emotions.push('rushed');
  }
  
  // Multiple punctuation = excited or frustrated
  const exclamationCount = (message.match(/!/g) || []).length;
  if (exclamationCount > 1 && !emotions.includes('excited')) {
    emotions.push('frustrated');
  }
  
  // Frustrated if all caps
  if (message === message.toUpperCase() && message.length > 3) {
    emotions.push('frustrated');
  }
  
  return emotions.length > 0 ? emotions[0] : 'neutral';
}

// Should escalate to human?
function shouldEscalate(issue) {
  const escalationTriggers = [
    'complaint',
    'error',
    'emergency',
    'refund',
    'manager',
    'speak to someone',
    'this is unacceptable',
    'terrible',
    'horrible',
    'worst',
    'cancel everything'
  ];

  return escalationTriggers.some(trigger => 
    issue.toLowerCase().includes(trigger)
  );
}

// Suggest add-on services
function suggestAddOn(currentService, clientPreferences = {}) {
  const addOnMap = {
    'haircut': ['deep conditioning', 'styling'],
    'color': ['gloss', 'treatment'],
    'highlights': ['toner', 'treatment'],
    'blowout': ['trim', 'treatment']
  };

  const service = currentService.toLowerCase();
  for (const [key, suggestions] of Object.entries(addOnMap)) {
    if (service.includes(key)) {
      return suggestions[0];
    }
  }

  return null;
}

// Response generation with emotional intelligence
// CRITICAL: Acknowledge emotion first, then respond
function respond(type, variables = {}, emotion = 'neutral') {
  const emotionResponses = lolaPersonality.responses[emotion];
  const neutralResponses = lolaPersonality.responses.neutral;
  
  let response = '';
  
  // Step 1: Acknowledge emotion (if not neutral or excited)
  if (emotion !== 'neutral' && emotion !== 'excited' && emotionResponses?.acknowledge) {
    response = emotionResponses.acknowledge + ' ';
  }
  
  // Step 2: Get emotion-specific response
  if (emotionResponses && emotionResponses[type]) {
    response += emotionResponses[type];
  } else if (neutralResponses && neutralResponses[type]) {
    response += neutralResponses[type];
  } else {
    response += "Let me help you with that.";
  }
  
  // Step 3: Replace variables
  Object.keys(variables).forEach(key => {
    response = response.replace(`[${key}]`, variables[key]);
  });
  
  // Step 4: Adjust verbosity for rushed clients (keep ultra-minimal)
  if (emotion === 'rushed') {
    response = response.split('.')[0] + '.';
  }
  
  return response;
}

// Format specific action responses
function formatLolaResponse(action, data, emotion = 'neutral') {
  switch (action) {
    case 'booking_confirmed':
      return respond('confirmation', {}, emotion) + ` ${formatDate(data.date)} at ${formatTime(data.time)}.`;
    
    case 'booking_cancelled':
      return respond('acknowledge', {}, emotion) + ' Your appointment has been cancelled.';
    
    case 'availability_check':
      if (data.slots && data.slots.length > 0) {
        return respond('options', {}, emotion);
      }
      return respond('unavailable', {}, emotion);
    
    case 'greeting':
      return respond('greeting', {}, emotion);
    
    default:
      return respond('guidance', {}, emotion);
  }
}

function formatDate(dateStr) {
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

function formatTime(timeStr) {
  const [hours, minutes] = timeStr.split(':');
  const hour = parseInt(hours);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${minutes} ${ampm}`;
}

export { 
  lolaPersonality, 
  detectEmotion,
  shouldEscalate, 
  suggestAddOn, 
  respond,
  formatLolaResponse
};