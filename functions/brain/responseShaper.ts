export interface ShapedResponse {
  speech: string;
  display: string;
  actions: ResponseAction[];
  tone: 'calm' | 'confident' | 'urgent' | 'empathetic';
  language: string;
  streaming: boolean;
}

export interface ResponseAction {
  label: string;
  type: 'navigation' | 'execution' | 'approval';
  page?: string;
  execute?: string;
  approvalToken?: string;
  requiresConfirmation: boolean;
}

export function shapeResponse(
  agentMessage: string,
  context: {
    intent: string;
    confidence: number;
    customerTier?: string;
    proposedAction?: any;
    requiresApproval?: boolean;
    urgency?: 'low' | 'medium' | 'high';
  },
  mode: 'short' | 'detailed' = 'short'
): ShapedResponse {
  
  // Determine tone
  const tone = determineTone(context.intent, context.urgency, context.confidence);
  
  // Shape for voice (concise, conversational)
  const speech = shapeForVoice(agentMessage, mode, context);
  
  // Shape for display (can be slightly longer)
  const display = mode === 'short' 
    ? agentMessage 
    : enhanceForDisplay(agentMessage, context);
  
  // Build actions
  const actions = buildActions(context);
  
  return {
    speech,
    display,
    actions,
    tone,
    language: 'en-US',
    streaming: mode === 'short'
  };
}

function determineTone(
  intent: string,
  urgency?: string,
  confidence?: number
): 'calm' | 'confident' | 'urgent' | 'empathetic' {
  
  if (urgency === 'high' || intent === 'complaint') {
    return 'urgent';
  }
  
  if (confidence && confidence < 0.6) {
    return 'empathetic';
  }
  
  if (intent === 'booking' || intent === 'status') {
    return 'confident';
  }
  
  return 'calm';
}

function shapeForVoice(
  message: string,
  mode: 'short' | 'detailed',
  context: any
): string {
  
  // Siri-style: short, confident, actionable
  if (mode === 'short') {
    // Remove technical terms
    let voice = message
      .replace(/merchant_id/gi, 'account')
      .replace(/Square/g, 'your system')
      .replace(/API/gi, 'connection')
      .replace(/\(.*?\)/g, '') // Remove parentheticals
      .trim();
    
    // Keep it under 20 words for voice
    const words = voice.split(' ');
    if (words.length > 20) {
      voice = words.slice(0, 20).join(' ') + '...';
    }
    
    // Add courtesy for VIP
    if (context.customerTier === 'vip') {
      if (!voice.toLowerCase().startsWith('welcome') && !voice.includes('priority')) {
        voice = 'Priority: ' + voice;
      }
    }
    
    return voice;
  }
  
  // Detailed mode: provide context
  return message;
}

function enhanceForDisplay(message: string, context: any): string {
  // Display can have more detail
  let enhanced = message;
  
  // Add visual indicators
  if (context.urgency === 'high') {
    enhanced = '⚠️ ' + enhanced;
  }
  
  if (context.customerTier === 'vip') {
    enhanced = '⭐ ' + enhanced;
  }
  
  return enhanced;
}

function buildActions(context: any): ResponseAction[] {
  const actions: ResponseAction[] = [];
  
  if (!context.proposedAction) return actions;
  
  const action = context.proposedAction;
  
  // Navigation action
  if (action.page) {
    actions.push({
      label: action.label || 'View',
      type: 'navigation',
      page: action.page,
      requiresConfirmation: false
    });
  }
  
  // Execution action (requires approval for writes)
  if (action.execute) {
    actions.push({
      label: action.label || 'Execute',
      type: context.requiresApproval ? 'approval' : 'execution',
      execute: action.execute,
      requiresConfirmation: context.requiresApproval || false
    });
  }
  
  return actions;
}

export function formatForStreaming(
  response: ShapedResponse,
  chunkSize: number = 50
): string[] {
  const chunks: string[] = [];
  const text = response.speech;
  
  // Split at natural boundaries (sentences, phrases)
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
  
  for (const sentence of sentences) {
    if (sentence.length <= chunkSize) {
      chunks.push(sentence.trim());
    } else {
      // Split long sentences at commas
      const phrases = sentence.split(/,\s*/);
      for (const phrase of phrases) {
        if (phrase.length <= chunkSize) {
          chunks.push(phrase.trim());
        } else {
          // Split by words as last resort
          const words = phrase.split(' ');
          let currentChunk = '';
          for (const word of words) {
            if ((currentChunk + ' ' + word).length <= chunkSize) {
              currentChunk += (currentChunk ? ' ' : '') + word;
            } else {
              if (currentChunk) chunks.push(currentChunk.trim());
              currentChunk = word;
            }
          }
          if (currentChunk) chunks.push(currentChunk.trim());
        }
      }
    }
  }
  
  return chunks;
}

export function generateConfirmationPrompt(
  action: ResponseAction,
  context: any
): string {
  if (action.execute === 'bookAppointment') {
    return `Book ${context.service} with ${context.teamMember} on ${context.date} at ${context.time}?`;
  }
  
  if (action.execute === 'sendMessage') {
    return `Send message to ${context.recipient}?`;
  }
  
  if (action.execute === 'cancelBooking') {
    return `Cancel appointment on ${context.date}?`;
  }
  
  return 'Confirm this action?';
}