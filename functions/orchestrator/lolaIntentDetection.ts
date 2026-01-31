// Advanced Natural Language Understanding for LOLA
// Infers intent without command syntax

export function detectIntent(message, context = {}) {
  const text = message.toLowerCase().trim();
  
  // Intent patterns with confidence scoring
  const intents = [
    {
      name: 'booking',
      patterns: [
        /book|schedule|appointment|reserve|get in|slot|available/i,
        /can i (come|get)/i,
        /do you have (any|time|space)/i,
        /i (need|want) (a|an|to)/i
      ],
      confidence: calculateConfidence(text, ['book', 'schedule', 'appointment', 'time', 'available'])
    },
    {
      name: 'rescheduling',
      patterns: [
        /reschedule|move|change|different (time|day)/i,
        /can i switch/i,
        /not (that|this) (time|day)/i
      ],
      confidence: calculateConfidence(text, ['reschedule', 'move', 'change', 'different'])
    },
    {
      name: 'cancellation',
      patterns: [
        /cancel|can't make it|won't be able/i,
        /need to cancel/i,
        /something came up/i
      ],
      confidence: calculateConfidence(text, ['cancel', "can't", "won't"])
    },
    {
      name: 'pricing_inquiry',
      patterns: [
        /how much|price|cost|expensive|afford|budget/i,
        /what('s| is) the (price|cost)/i
      ],
      confidence: calculateConfidence(text, ['price', 'cost', 'expensive', 'much', 'budget'])
    },
    {
      name: 'consultation',
      patterns: [
        /consultation|advice|recommend|suggest|help me decide/i,
        /what (do|would) you (recommend|suggest)/i,
        /not sure (what|which)/i
      ],
      confidence: calculateConfidence(text, ['consultation', 'advice', 'recommend', 'suggest'])
    },
    {
      name: 'urgency',
      patterns: [
        /urgent|emergency|asap|today|now|immediately|soon/i,
        /last minute|really need/i
      ],
      confidence: calculateConfidence(text, ['urgent', 'today', 'now', 'asap', 'immediately'])
    }
  ];

  // Find best matching intent
  let bestIntent = { name: 'unknown', confidence: 0 };
  
  for (const intent of intents) {
    let matched = false;
    for (const pattern of intent.patterns) {
      if (pattern.test(text)) {
        matched = true;
        break;
      }
    }
    
    if (matched && intent.confidence > bestIntent.confidence) {
      bestIntent = { name: intent.name, confidence: intent.confidence };
    }
  }

  return bestIntent;
}

function calculateConfidence(text, keywords) {
  let score = 0;
  const words = text.split(/\s+/);
  
  for (const keyword of keywords) {
    if (text.includes(keyword)) {
      score += 0.2;
    }
  }
  
  // Length penalty for very short messages
  if (words.length < 3) {
    score *= 0.7;
  }
  
  return Math.min(score, 1.0);
}

export function extractEntities(message) {
  const entities = {
    date: null,
    time: null,
    service: null,
    stylist: null,
    urgency: null,
    budget_sensitivity: null
  };

  const text = message.toLowerCase();

  // Date extraction
  const datePatterns = [
    { pattern: /\b(today|tomorrow|tonight)\b/i, value: 'relative' },
    { pattern: /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i, value: 'day_name' },
    { pattern: /\b\d{1,2}\/\d{1,2}\b/, value: 'date_format' },
    { pattern: /\b(next|this) (week|month)\b/i, value: 'relative_period' }
  ];

  for (const dp of datePatterns) {
    const match = text.match(dp.pattern);
    if (match) {
      entities.date = { raw: match[0], type: dp.value };
      break;
    }
  }

  // Time extraction
  const timePatterns = [
    { pattern: /\b\d{1,2}:\d{2}\s*(am|pm)?\b/i, value: 'explicit' },
    { pattern: /\b(morning|afternoon|evening|night)\b/i, value: 'period' },
    { pattern: /\baround\s+\d{1,2}\b/i, value: 'approximate' }
  ];

  for (const tp of timePatterns) {
    const match = text.match(tp.pattern);
    if (match) {
      entities.time = { raw: match[0], type: tp.value };
      break;
    }
  }

  // Service extraction (common services)
  const services = ['haircut', 'color', 'highlights', 'balayage', 'blowout', 'trim', 'style', 'treatment'];
  for (const service of services) {
    if (text.includes(service)) {
      entities.service = service;
      break;
    }
  }

  // Urgency detection
  if (/urgent|asap|today|now|emergency|soon/i.test(text)) {
    entities.urgency = 'high';
  } else if (/sometime|whenever|flexible|no rush/i.test(text)) {
    entities.urgency = 'low';
  }

  // Budget sensitivity
  if (/expensive|afford|budget|cheap|cost too much/i.test(text)) {
    entities.budget_sensitivity = 'high';
  }

  return entities;
}