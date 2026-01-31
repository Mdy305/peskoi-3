import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { LolaMonitor, categorizeError } from './lolaUtils/monitoring.ts';
import { withCircuitBreaker, withRetry, getOfflineResponse, getCircuitBreakerStatus } from './lolaUtils/fallbacks.ts';
import {
  loadConversationHistory,
  saveUserMessage,
  saveAssistantMessage,
  generateConversationId
} from './lolaUtils/conversationManager.ts';

// Map PESKOI_BRAIN intents to internal brain.ts states if needed, but primarily we pass through
// The VoiceCommand frontend expects: ack, speech, overlay, proposal, clarify, done

Deno.serve(async (req) => {
  const monitor = new LolaMonitor();
  let metric;

  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let { text, conversation_id, stream = true, voice = false } = await req.json();

    if (!text) {
      return Response.json({ error: 'text required' }, { status: 400 });
    }

    // Generate conversation ID if not provided
    if (!conversation_id) {
      conversation_id = generateConversationId(user.id);
      console.log('[Brain] Generated conversation ID:', conversation_id);
    }

    // Start monitoring
    metric = monitor.startRequest(user.id, conversation_id);

    // 1. Immediate ACK to keep UI responsive
    const events = [];
    events.push({
      type: 'ack',
      speech: 'One moment...',
      emotion: 'focused'
    });

    // 2. Load conversation history for context
    let conversationHistory = [];
    try {
      conversationHistory = await loadConversationHistory(base44, conversation_id, user.id, 20);
      console.log(`[Brain] Loaded ${conversationHistory.length} previous messages`);
    } catch (error) {
      console.warn('[Brain] Failed to load conversation history:', error);
      // Continue without history
    }

    // 3. Save user message
    await saveUserMessage(base44, conversation_id, user.id, text, {
      voice_mode: voice,
      timestamp: new Date().toISOString()
    });

    // 4. Call Unified PESKOI_BRAIN with resilience
    let brainResult;
    try {
      // Check circuit breaker status
      const cbStatus = getCircuitBreakerStatus();
      if (cbStatus.state === 'open') {
        console.warn('[Brain] Circuit breaker is OPEN, using offline response');
        throw new Error('Circuit breaker open');
      }

      // Invoke with retry and circuit breaker protection
      brainResult = await withCircuitBreaker(async () => {
        return await withRetry(async () => {
          const invokeRes = await base44.functions.invoke('PESKOI_BRAIN', {
            source: 'voice_command',
            text: text,
            payload: {
              conversation_id,
              voice_mode: voice,
              conversation_history: conversationHistory
            }
          });
          return invokeRes.data;
        });
      });

      // Success - log metrics
      monitor.endRequest(metric, true, {
        brainAgent: brainResult.agent,
        intent: brainResult.intent,
        tokenCount: brainResult.tokenCount
      });

    } catch (err) {
      const { category, message } = categorizeError(err);

      console.error('[Brain] PESKOI_BRAIN invocation failed:', {
        category,
        message,
        conversationId: conversation_id
      });

      // Log error metrics
      monitor.endRequest(metric, false, {
        errorCategory: category,
        errorMessage: message
      });

      // Return offline response based on query
      const offlineResponse = getOfflineResponse(text);

      return streamResponse([
        ...events,
        {
          type: 'speech',
          speech: offlineResponse,
          emotion: 'calm'
        },
        { type: 'done' }
      ]);
    }

    // 5. Map PESKOI_BRAIN response to Voice Stream Events
    // Brain returns: { agent, message, ui, proposedAction, overlayType, overlayData, requiresConfirmation, ... }

    if (brainResult.error) {
      events.push({
        type: 'speech',
        speech: 'I encountered an issue accessing that information.',
        emotion: 'concerned'
      });
      events.push({ type: 'done' });
      return streamResponse(events);
    }

    // Save assistant response
    await saveAssistantMessage(base44, conversation_id, user.id, brainResult.message, {
      agent: brainResult.agent,
      intent: brainResult.intent,
      timestamp: new Date().toISOString()
    });

    // Handle Proactive/Clarification (if brain supports it in future, mostly current brain is single-turn)
    // For now, map the main message
    const speechEvent: any = {
      type: 'speech',
      speech: brainResult.message || 'I understand.',
      emotion: mapAnimationToEmotion(brainResult.ui?.animation)
    };

    // Pass through audio_url if present (for premium voice)
    if (brainResult.audio_url) {
      speechEvent.audio_url = brainResult.audio_url;
    }

    events.push(speechEvent);

    // Handle Overlay/UI
    if (brainResult.overlayType && brainResult.overlayData) {
      events.push({
        type: 'overlay',
        overlayType: brainResult.overlayType,
        overlayData: brainResult.overlayData
      });
    } else if (brainResult.ui?.surface) {
      // Map UI surface to overlay if applicable, or generic visual update
      // For now, if no explicit overlay data, we might just rely on speech
    }

    // Handle Proposed Actions (Approval Workflows)
    if (brainResult.proposedAction && brainResult.requiresConfirmation) {
      events.push({
        type: 'proposal',
        proposal: {
          ...brainResult.proposedAction,
          description: brainResult.message // Use message as description for proposal
        }
      });
    }

    events.push({ type: 'done' });
    return streamResponse(events);

  } catch (error) {
    console.error('[Brain] Wrapper error:', error);

    // Log error if metric exists
    if (metric) {
      const { category, message } = categorizeError(error);
      monitor.endRequest(metric, false, {
        errorCategory: category,
        errorMessage: message
      });
    }

    return streamResponse([
      { type: 'speech', speech: 'System error occurred. Please try again.' },
      { type: 'done' }
    ]);
  }
});

function mapAnimationToEmotion(animation: string | undefined): string {
  switch (animation) {
    case 'processing': return 'thinking';
    case 'success': return 'success';
    case 'alert': return 'alert';
    case 'idle': return 'calm';
    default: return 'calm';
  }
}

function streamResponse(events: any[]) {
  const stream = new ReadableStream({
    start(controller) {
      events.forEach(event => {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(event) + '\n'));
      });
      controller.close();
    }
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    }
  });
}