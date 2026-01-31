import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

export interface ConversationState {
  threadId: string;
  tenantId: string;
  userId: string;
  history: ConversationMessage[];
  lastIntent: string | null;
  slots: Record<string, any>;
  pendingProposal: any | null;
  language: string;
  voicePreference: string | null;
  createdAt: string;
  updatedAt: string;
  replayIndex: number;
}

export interface ConversationMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  intent?: string;
  confidence?: number;
}

export async function loadConversationState(
  base44: any,
  tenantId: string,
  userId: string,
  threadId?: string
): Promise<ConversationState> {
  const actualThreadId = threadId || `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  
  // Try to load from user metadata
  const user = await base44.auth.me();
  const storedStates = user.conversation_states || {};
  const stateKey = `${tenantId}:${userId}:${actualThreadId}`;
  
  if (storedStates[stateKey]) {
    return storedStates[stateKey];
  }
  
  // Create new state
  return {
    threadId: actualThreadId,
    tenantId,
    userId,
    history: [],
    lastIntent: null,
    slots: {},
    pendingProposal: null,
    language: 'en-US',
    voicePreference: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    replayIndex: 0
  };
}

export async function saveConversationState(
  base44: any,
  state: ConversationState
): Promise<void> {
  const user = await base44.auth.me();
  const storedStates = user.conversation_states || {};
  const stateKey = `${state.tenantId}:${state.userId}:${state.threadId}`;
  
  storedStates[stateKey] = {
    ...state,
    updatedAt: new Date().toISOString()
  };
  
  // Keep only last 10 conversations per user
  const keys = Object.keys(storedStates);
  if (keys.length > 10) {
    const sorted = keys.sort((a, b) => {
      const aTime = new Date(storedStates[a].updatedAt).getTime();
      const bTime = new Date(storedStates[b].updatedAt).getTime();
      return bTime - aTime;
    });
    
    const toKeep = sorted.slice(0, 10);
    const newStates: Record<string, any> = {};
    toKeep.forEach(k => newStates[k] = storedStates[k]);
    
    await base44.auth.updateMe({ conversation_states: newStates });
  } else {
    await base44.auth.updateMe({ conversation_states: storedStates });
  }
}

export function addMessage(
  state: ConversationState,
  role: 'user' | 'assistant' | 'system',
  content: string,
  intent?: string,
  confidence?: number
): ConversationState {
  return {
    ...state,
    history: [
      ...state.history,
      {
        role,
        content,
        timestamp: new Date().toISOString(),
        intent,
        confidence
      }
    ],
    replayIndex: state.replayIndex + 1
  };
}

export function updateSlots(
  state: ConversationState,
  newSlots: Record<string, any>
): ConversationState {
  return {
    ...state,
    slots: {
      ...state.slots,
      ...newSlots
    }
  };
}

export function clearPendingProposal(state: ConversationState): ConversationState {
  return {
    ...state,
    pendingProposal: null
  };
}