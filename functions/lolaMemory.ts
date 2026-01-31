import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// LOLA Memory Management - Persistent client memory

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { action, client_id, data } = await req.json();

    if (!client_id) {
      return Response.json({ error: 'client_id required' }, { status: 400 });
    }

    switch (action) {
      case 'recall':
        return await recallMemory(base44, client_id);
      
      case 'update_preference':
        return await updatePreference(base44, client_id, data);
      
      case 'record_rejection':
        return await recordRejection(base44, client_id, data);
      
      case 'record_emotion':
        return await recordEmotion(base44, client_id, data);
      
      case 'update_interaction':
        return await updateInteraction(base44, client_id, data);
      
      default:
        return Response.json({ error: 'Invalid action' }, { status: 400 });
    }

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});

async function recallMemory(base44, client_id) {
  const memories = await base44.asServiceRole.entities.ClientMemory.filter({ client_id });
  
  if (memories.length === 0) {
    // Create new memory record
    const newMemory = await base44.asServiceRole.entities.ClientMemory.create({
      client_id,
      preferences: {},
      rejections: [],
      emotional_history: [],
      interaction_summary: {
        total_interactions: 0,
        frustrated_count: 0,
        successful_bookings: 0
      },
      behavior_pattern: 'new_client'
    });
    
    return Response.json({ memory: newMemory, is_new: true });
  }

  return Response.json({ memory: memories[0], is_new: false });
}

async function updatePreference(base44, client_id, data) {
  const memories = await base44.asServiceRole.entities.ClientMemory.filter({ client_id });
  
  let memory;
  if (memories.length === 0) {
    memory = await base44.asServiceRole.entities.ClientMemory.create({
      client_id,
      preferences: data,
      behavior_pattern: 'new_client'
    });
  } else {
    const existing = memories[0];
    const updatedPreferences = {
      ...existing.preferences,
      ...data
    };
    
    memory = await base44.asServiceRole.entities.ClientMemory.update(existing.id, {
      preferences: updatedPreferences
    });
  }

  return Response.json({ success: true, memory });
}

async function recordRejection(base44, client_id, data) {
  const memories = await base44.asServiceRole.entities.ClientMemory.filter({ client_id });
  
  if (memories.length === 0) {
    return Response.json({ error: 'Memory not found' }, { status: 404 });
  }

  const memory = memories[0];
  const rejection = {
    type: data.type,
    value: data.value,
    date: new Date().toISOString(),
    reason: data.reason || null
  };

  const updatedRejections = [...(memory.rejections || []), rejection];

  const updated = await base44.asServiceRole.entities.ClientMemory.update(memory.id, {
    rejections: updatedRejections
  });

  return Response.json({ success: true, rejection, memory: updated });
}

async function recordEmotion(base44, client_id, data) {
  const memories = await base44.asServiceRole.entities.ClientMemory.filter({ client_id });
  
  if (memories.length === 0) {
    return Response.json({ error: 'Memory not found' }, { status: 404 });
  }

  const memory = memories[0];
  const emotion = {
    emotion: data.emotion,
    date: new Date().toISOString(),
    resolved: data.resolved || false,
    escalated: data.escalated || false
  };

  const updatedHistory = [...(memory.emotional_history || []), emotion];
  
  // Keep only last 20 emotional records
  const trimmedHistory = updatedHistory.slice(-20);

  // Update frustrated count if applicable
  const summary = memory.interaction_summary || {};
  if (data.emotion === 'frustrated') {
    summary.frustrated_count = (summary.frustrated_count || 0) + 1;
  }

  const updated = await base44.asServiceRole.entities.ClientMemory.update(memory.id, {
    emotional_history: trimmedHistory,
    interaction_summary: summary
  });

  return Response.json({ success: true, emotion, memory: updated });
}

async function updateInteraction(base44, client_id, data) {
  const memories = await base44.asServiceRole.entities.ClientMemory.filter({ client_id });
  
  if (memories.length === 0) {
    return Response.json({ error: 'Memory not found' }, { status: 404 });
  }

  const memory = memories[0];
  const summary = memory.interaction_summary || {};

  summary.total_interactions = (summary.total_interactions || 0) + 1;
  summary.last_interaction = new Date().toISOString();

  if (data.booking_success) {
    summary.successful_bookings = (summary.successful_bookings || 0) + 1;
    summary.last_booking = new Date().toISOString();
  }

  // Determine behavior pattern
  let pattern = 'new_client';
  if (summary.total_interactions > 10) {
    pattern = 'repeat_client';
  }
  if (summary.frustrated_count > 2) {
    pattern = 'hesitant';
  }

  const updated = await base44.asServiceRole.entities.ClientMemory.update(memory.id, {
    interaction_summary: summary,
    behavior_pattern: pattern
  });

  return Response.json({ success: true, memory: updated });
}