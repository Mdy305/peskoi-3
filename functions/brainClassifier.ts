import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

/**
 * PESKOI Brain Intent Classifier
 * Converts natural language → structured intent
 */

const INTENT_PATTERNS = {
  booking: [
    /\b(book|appointment|schedule|availability|calendar|slots?)\b/i,
    /\b(open|close|hours?|when can)\b/i,
    /\b(double.?book|conflict|overlap)\b/i
  ],
  inbox: [
    /\b(message|chat|whatsapp|instagram|facebook|dm|reply)\b/i,
    /\b(unanswered|pending|waiting|respond)\b/i
  ],
  call: [
    /\b(call|phone|voice|rang|dial)\b/i,
    /\b(missed|voicemail|callback)\b/i
  ],
  marketing: [
    /\b(campaign|market|promo|offer|discount|retention)\b/i,
    /\b(churn|lost|inactive|reactivate)\b/i,
    /\b(email|sms|blast|outreach)\b/i
  ],
  feedback: [
    /\b(review|rating|feedback|complain|negative)\b/i,
    /\b(improvement|training|quality|service)\b/i
  ],
  inventory: [
    /\b(inventory|stock|product|supply|reorder)\b/i,
    /\b(running.?low|out.?of|shortage)\b/i
  ],
  system: [
    /\b(status|health|check|connection|error)\b/i,
    /\b(square|sync|webhook|oauth)\b/i
  ]
};

export function classifyIntent(input) {
  const text = (input.text || '').toLowerCase();

  // Check each domain
  for (const [domain, patterns] of Object.entries(INTENT_PATTERNS)) {
    if (patterns.some(pattern => pattern.test(text))) {
      return {
        domain,
        action: inferAction(domain, text),
        confidence: 0.8,
        source: input.source || 'unknown'
      };
    }
  }

  // Default: system health check
  return {
    domain: 'system',
    action: 'health_check',
    confidence: 0.5,
    source: input.source || 'unknown'
  };
}

function inferAction(domain, text) {
  const actionMap = {
    booking: text.includes('conflict') ? 'detect_conflicts' : 'analyze_availability',
    inbox: text.includes('reply') ? 'draft_replies' : 'summarize_messages',
    call: text.includes('missed') ? 'list_missed' : 'analyze_calls',
    marketing: text.includes('campaign') ? 'suggest_campaign' : 'analyze_retention',
    feedback: text.includes('negative') ? 'analyze_complaints' : 'suggest_improvements',
    inventory: text.includes('low') ? 'check_stock' : 'analyze_usage',
    system: 'health_check'
  };

  return actionMap[domain] || 'analyze';
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { text, source } = await req.json();

    const intent = classifyIntent({ text, source });

    return Response.json({
      intent,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    return Response.json({
      error: error.message
    }, { status: 500 });
  }
});