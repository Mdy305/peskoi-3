import { ConversationState } from './conversationState.ts';

export interface RepairResult {
  repaired: boolean;
  intent: string;
  confidence: number;
  clarificationNeeded: boolean;
  clarificationQuestion?: string;
  suggestedIntents?: string[];
}

const CONFIDENCE_THRESHOLD = 0.6;

export async function repairIntent(
  originalIntent: string,
  confidence: number,
  userInput: string,
  conversationState: ConversationState,
  squareContext: any,
  base44: any
): Promise<RepairResult> {
  
  // High confidence, no repair needed
  if (confidence >= 0.85) {
    return {
      repaired: false,
      intent: originalIntent,
      confidence,
      clarificationNeeded: false
    };
  }
  
  // Low confidence, use context to repair
  if (confidence < CONFIDENCE_THRESHOLD) {
    const repairedIntent = await contextualRerank(
      userInput,
      conversationState,
      squareContext,
      base44
    );
    
    if (repairedIntent.confidence >= CONFIDENCE_THRESHOLD) {
      return {
        repaired: true,
        intent: repairedIntent.intent,
        confidence: repairedIntent.confidence,
        clarificationNeeded: false
      };
    }
    
    // Still low confidence, ask for clarification
    const clarification = generateClarification(
      userInput,
      repairedIntent.candidates,
      conversationState
    );
    
    return {
      repaired: false,
      intent: originalIntent,
      confidence,
      clarificationNeeded: true,
      clarificationQuestion: clarification.question,
      suggestedIntents: clarification.options
    };
  }
  
  // Medium confidence, validate against context
  const validation = await validateAgainstContext(
    originalIntent,
    userInput,
    conversationState,
    squareContext
  );
  
  if (validation.valid) {
    return {
      repaired: false,
      intent: originalIntent,
      confidence,
      clarificationNeeded: false
    };
  }
  
  // Context suggests different intent
  return {
    repaired: true,
    intent: validation.suggestedIntent,
    confidence: validation.confidence,
    clarificationNeeded: false
  };
}

async function contextualRerank(
  userInput: string,
  state: ConversationState,
  squareContext: any,
  base44: any
): Promise<{ intent: string; confidence: number; candidates: string[] }> {
  
  const recentContext = state.history.slice(-3).map(m => m.content).join('\n');
  const lastIntent = state.lastIntent;
  const slots = state.slots;
  
  // Use LLM with full context
  const prompt = `You are analyzing user intent with conversation context.

Recent conversation:
${recentContext}

Last intent: ${lastIntent || 'none'}
Current slots: ${JSON.stringify(slots)}

User just said: "${userInput}"

Available intents: booking, cancellation, inquiry, complaint, status, conversations, calls, diagnostics, customers, team, services

What is the most likely intent? Consider:
- Follow-up questions usually continue previous intent
- Corrections ("no, I meant...") override previous
- Greetings after action suggest new intent

Return JSON only:
{
  "intent": "most_likely_intent",
  "confidence": 0.0-1.0,
  "reasoning": "brief explanation",
  "alternatives": ["intent1", "intent2"]
}`;

  try {
    const result = await base44.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: 'object',
        properties: {
          intent: { type: 'string' },
          confidence: { type: 'number' },
          reasoning: { type: 'string' },
          alternatives: { type: 'array', items: { type: 'string' } }
        }
      }
    });
    
    return {
      intent: result.intent,
      confidence: result.confidence,
      candidates: result.alternatives || []
    };
  } catch {
    return {
      intent: 'unknown',
      confidence: 0.3,
      candidates: ['booking', 'status', 'inquiry']
    };
  }
}

async function validateAgainstContext(
  intent: string,
  userInput: string,
  state: ConversationState,
  squareContext: any
): Promise<{ valid: boolean; suggestedIntent: string; confidence: number }> {
  
  // If talking about appointments but no bookings exist
  if (intent === 'booking' && squareContext.bookings.length === 0) {
    if (userInput.toLowerCase().includes('cancel') || userInput.toLowerCase().includes('reschedule')) {
      return {
        valid: false,
        suggestedIntent: 'inquiry',
        confidence: 0.8
      };
    }
  }
  
  // If asking about team but no team members
  if (intent === 'team' && squareContext.team.length === 0) {
    return {
      valid: false,
      suggestedIntent: 'diagnostics',
      confidence: 0.7
    };
  }
  
  // If last intent was booking and user gives time/date
  if (state.lastIntent === 'booking' && /\d{1,2}(am|pm|:)/i.test(userInput)) {
    return {
      valid: true,
      suggestedIntent: 'booking',
      confidence: 0.9
    };
  }
  
  return {
    valid: true,
    suggestedIntent: intent,
    confidence: 0.75
  };
}

function generateClarification(
  userInput: string,
  candidates: string[],
  state: ConversationState
): { question: string; options: string[] } {
  
  const top2 = candidates.slice(0, 2);
  
  if (top2.includes('booking') && top2.includes('cancellation')) {
    return {
      question: 'Did you want to book a new appointment or modify an existing one?',
      options: ['booking', 'cancellation']
    };
  }
  
  if (top2.includes('conversations') && top2.includes('calls')) {
    return {
      question: 'Are you asking about messages or phone calls?',
      options: ['conversations', 'calls']
    };
  }
  
  if (top2.includes('customers') && top2.includes('booking')) {
    return {
      question: 'Would you like to view customers or book an appointment?',
      options: ['customers', 'booking']
    };
  }
  
  return {
    question: 'I\'m not sure what you meant. Could you rephrase that?',
    options: top2
  };
}

export function handleCorrection(
  userInput: string,
  state: ConversationState
): { isCorrection: boolean; correctedSlot?: string; correctedValue?: any } {
  
  const normalized = userInput.toLowerCase();
  
  // Detect correction phrases
  const correctionPatterns = [
    /no[,\s]+(i\s+)?(meant|said|want)/i,
    /actually[,\s]+(it'?s|i\s+want)/i,
    /sorry[,\s]+(i\s+)?(meant|said)/i,
    /change\s+that\s+to/i,
    /not\s+\w+[,\s]+(\w+)/i
  ];
  
  const isCorrection = correctionPatterns.some(p => p.test(normalized));
  
  if (!isCorrection) {
    return { isCorrection: false };
  }
  
  // Try to extract what's being corrected
  if (state.lastIntent === 'booking') {
    // Time correction
    const timeMatch = normalized.match(/(\d{1,2}:\d{2}|\d{1,2}\s*(am|pm))/i);
    if (timeMatch) {
      return {
        isCorrection: true,
        correctedSlot: 'time',
        correctedValue: timeMatch[0]
      };
    }
    
    // Date correction
    const dateMatch = normalized.match(/(tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i);
    if (dateMatch) {
      return {
        isCorrection: true,
        correctedSlot: 'date',
        correctedValue: dateMatch[0]
      };
    }
  }
  
  return { isCorrection: true };
}