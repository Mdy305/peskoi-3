import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { detectEmotion, respond } from './orchestrator/lolaPersonality.js';

// Adaptive behavior engine - adjusts Lola's behavior based on memory

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { client_id, message, context } = await req.json();

    if (!client_id) {
      return Response.json({ error: 'client_id required' }, { status: 400 });
    }

    // Recall memory
    const memoryRes = await base44.asServiceRole.functions.invoke('lolaMemory', {
      action: 'recall',
      client_id
    });

    const memory = memoryRes.data?.memory;
    if (!memory) {
      return Response.json({ error: 'Memory not found' }, { status: 404 });
    }

    // Generate adaptive response
    const adaptiveContext = buildAdaptiveContext(memory);
    const response = generateAdaptiveResponse(message, memory, context, adaptiveContext);

    // Update interaction count
    await base44.asServiceRole.functions.invoke('lolaMemory', {
      action: 'update_interaction',
      client_id,
      data: { booking_success: false }
    });

    return Response.json(response);

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});

function buildAdaptiveContext(memory) {
  const context = {
    verbosity: 'normal',
    confidence: 'moderate',
    upsell_enabled: true,
    acknowledge_history: false
  };

  // Adjust based on behavior pattern
  if (memory.behavior_pattern === 'repeat_client') {
    context.verbosity = 'minimal';
    context.confidence = 'high';
  }

  if (memory.behavior_pattern === 'hesitant') {
    context.verbosity = 'detailed';
    context.confidence = 'low';
    context.upsell_enabled = false;
  }

  if (memory.behavior_pattern === 'price_conscious') {
    context.upsell_enabled = false;
  }

  // Check emotional history
  const recentEmotions = memory.emotional_history?.slice(-5) || [];
  const recentFrustration = recentEmotions.filter(e => e.emotion === 'frustrated').length;

  if (recentFrustration > 1) {
    context.acknowledge_history = true;
    context.verbosity = 'minimal';
    context.upsell_enabled = false;
  }

  // Check communication style preference
  if (memory.preferences?.communication_style === 'direct') {
    context.verbosity = 'minimal';
  } else if (memory.preferences?.communication_style === 'minimal') {
    context.verbosity = 'ultra_minimal';
  }

  return context;
}

function generateAdaptiveResponse(message, memory, userContext, adaptiveContext) {
  const emotion = detectEmotion(message);

  // Check for rejected suggestions
  const rejections = memory.rejections || [];
  const shouldAvoid = rejections.map(r => r.value.toLowerCase());

  // Build response based on adaptive context
  let reply = '';

  if (adaptiveContext.acknowledge_history && memory.interaction_summary?.frustrated_count > 0) {
    reply = "I want to make sure this goes smoothly. ";
  }

  // Adjust tone based on verbosity
  if (adaptiveContext.verbosity === 'ultra_minimal') {
    reply += respond('confirmation', {}, emotion);
  } else if (adaptiveContext.verbosity === 'minimal') {
    reply += respond('options', {}, emotion);
  } else {
    reply += respond('guidance', {}, emotion);
  }

  return {
    reply,
    suggestions: generateAdaptiveSuggestions(memory, shouldAvoid),
    context: adaptiveContext
  };
}

function generateAdaptiveSuggestions(memory, avoided) {
  const suggestions = [];

  // Preferred services first
  const preferred = memory.preferences?.preferred_services || [];
  preferred.forEach(service => {
    if (!avoided.includes(service.toLowerCase())) {
      suggestions.push(service);
    }
  });

  // Default suggestions if no preferences
  if (suggestions.length === 0) {
    suggestions.push('Check availability', 'View services', 'Book appointment');
  }

  return suggestions.slice(0, 3);
}