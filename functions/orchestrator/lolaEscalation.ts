// Escalation Rules for LOLA
// Graceful handoff to human when needed

export function shouldEscalate(message, context = {}) {
  const text = message.toLowerCase();
  
  // Legal or medical topics
  const legalMedical = [
    /\b(lawsuit|legal|lawyer|attorney|sue|court)\b/i,
    /\b(medical|health|condition|prescription|doctor|injury)\b/i,
    /\b(allerg(y|ic)|reaction|infection|pain|bleeding)\b/i
  ];
  
  for (const pattern of legalMedical) {
    if (pattern.test(text)) {
      return {
        escalate: true,
        reason: 'legal_medical',
        message: "I want to make sure you get the right guidance. Let me connect you with someone who can help properly."
      };
    }
  }
  
  // Payment disputes
  const paymentDisputes = [
    /\b(refund|charge(d)?|bill(ed)?|payment|dispute|overcharg(e|ed))\b/i,
    /\b(didn't (pay|charge)|wrong (amount|price))\b/i
  ];
  
  for (const pattern of paymentDisputes) {
    if (pattern.test(text) && /problem|issue|wrong|mistake|error/i.test(text)) {
      return {
        escalate: true,
        reason: 'payment_dispute',
        message: "I'll have our team look into this right away. Let me get someone who can review your account."
      };
    }
  }
  
  // Persistent frustration
  if (context.emotion === 'frustrated' && context.interaction_count > 2) {
    return {
      escalate: true,
      reason: 'persistent_frustration',
      message: "I want to make sure this is handled right. Let me connect you with someone who can help directly."
    };
  }
  
  // Low confidence threshold
  if (context.confidence < 0.4 && context.intent === 'booking') {
    return {
      escalate: true,
      reason: 'low_confidence',
      message: "I want to make sure I understand exactly what you need. Let me have someone call you."
    };
  }
  
  // Explicit request for human
  if (/\b(human|person|someone|manager|owner|staff)\b/i.test(text) && 
      /\b(talk|speak|connect|get|need)\b/i.test(text)) {
    return {
      escalate: true,
      reason: 'explicit_request',
      message: "Of course. I'll have someone reach out to you shortly."
    };
  }
  
  // VIP override situations
  if (context.client_tier === 'vip' && /urgent|immediate|now/i.test(text)) {
    return {
      escalate: true,
      reason: 'vip_override',
      message: "Let me get you taken care of right away."
    };
  }
  
  return { escalate: false };
}

export function logEscalation(base44, escalation, context) {
  return base44.asServiceRole.entities.AuditLog.create({
    type: 'lola_escalation',
    reason: escalation.reason,
    client_id: context.client_id,
    message: context.message,
    context,
    timestamp: new Date().toISOString()
  });
}