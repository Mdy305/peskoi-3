import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { message, channel, client_id, context } = await req.json();

    // Fetch business config
    const businesses = await base44.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ error: 'Business not configured' }, { status: 400 });
    }
    const business = businesses[0];

    // Load client memory if available
    let clientMemory = null;
    let isVIP = false;
    if (client_id) {
      const memories = await base44.entities.ClientMemory.filter({
        merchant_id: business.merchant_id,
        client_id: client_id
      });
      clientMemory = memories.length > 0 ? memories[0] : null;
      
      // VIP detection
      if (clientMemory) {
        isVIP = clientMemory.behavior_pattern === 'vip' || 
                clientMemory.interaction_summary?.successful_bookings >= 5 ||
                (clientMemory.interaction_summary?.total_interactions >= 10 && 
                 clientMemory.interaction_summary?.frustrated_count === 0);
      }
    }

    // Intent detection
    const intent = await detectIntent(message, clientMemory, base44);
    
    // Check for upsell opportunities (revenue-safe)
    const upsellSuggestion = await checkUpsellOpportunity(intent, clientMemory, business, base44);

    // Detect if specialized agent needed
    const needsSpecialist = await shouldUseSpecialist(intent, message, clientMemory);
    
    let response;
    if (needsSpecialist) {
      // Route to specialized agent
      response = await routeToSpecialist(needsSpecialist, message, client_id, business, clientMemory, base44);
    } else {
      // Standard orchestrator flow
      switch (intent.type) {
        case 'booking':
          response = await handleBooking(intent, business, clientMemory, base44, isVIP);
          break;
        case 'reschedule':
          response = await handleReschedule(intent, business, clientMemory, base44, isVIP);
          break;
        case 'cancel':
          response = await handleCancel(intent, business, clientMemory, base44);
          break;
        case 'information':
          response = await handleInformation(intent, business, clientMemory, base44);
          break;
        case 'complaint':
          response = await handleComplaint(intent, business, clientMemory, base44);
          break;
        case 'escalation':
          response = await handleEscalation(intent, business, clientMemory, base44);
          break;
        default:
          response = { text: "I'm here to help. What can I do for you?", action: 'clarify' };
      }
    }
    
    // Attach revenue-safe upsell if appropriate
    if (upsellSuggestion && response.action !== 'escalate') {
      response.text = `${response.text}\n\n${upsellSuggestion}`;
    }

    // Update client memory
    if (client_id && intent.type !== 'information') {
      await updateClientMemory(client_id, business.merchant_id, intent, response, base44);
    }

    // Log interaction
    await base44.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_message_sent',
      actor: 'LOLA',
      actor_role: 'ai',
      trigger: `${channel}_message`,
      client_id_hash: client_id ? hashClientId(client_id) : null,
      parameters: { intent: intent.type, channel },
      outcome: 'success',
      timestamp: new Date().toISOString()
    });

    return Response.json({
      response: response.text,
      action: response.action,
      intent: intent.type,
      execution: response.execution || null
    });

  } catch (error) {
    console.error('LOLA orchestrator error:', error);
    return Response.json({ 
      error: 'I apologize, I encountered an issue. Let me connect you with my colleague.',
      escalate: true 
    }, { status: 500 });
  }
});

async function detectIntent(message, clientMemory, base44) {
  const prompt = `Analyze this client message and determine intent.

Message: "${message}"

${clientMemory ? `Client history: ${JSON.stringify(clientMemory.preferences)}` : 'New client'}

Respond with JSON: { "type": "booking|reschedule|cancel|information|complaint|escalation", "confidence": 0-1, "details": {} }`;

  const result = await base44.integrations.Core.InvokeLLM({
    prompt,
    response_json_schema: {
      type: "object",
      properties: {
        type: { type: "string" },
        confidence: { type: "number" },
        details: { type: "object" }
      }
    }
  });

  return result;
}

async function handleBooking(intent, business, clientMemory, base44, isVIP = false) {
  // VIP priority handling
  if (isVIP) {
    const vipPrefix = "I'll prioritize this for you. ";
    
    // Check if we have enough information
    const hasPreferences = clientMemory?.preferences?.preferred_services?.length > 0;
    
    if (hasPreferences) {
      const service = clientMemory.preferences.preferred_services[0];
      const availabilityRes = await base44.functions.invoke('squareGetAvailability', {
        service_name: service
      });

      if (availabilityRes.data?.slots?.length > 0) {
        const slot = availabilityRes.data.slots[0];
        return {
          text: `${vipPrefix}I have you for ${service} on ${slot.date} at ${slot.time}. Confirming now.`,
          action: 'execute',
          execution: { type: 'booking', slot, service }
        };
      }
    }
  }
  
  // Standard booking flow
  const hasPreferences = clientMemory?.preferences?.preferred_services?.length > 0;
  
  if (hasPreferences) {
    const service = clientMemory.preferences.preferred_services[0];
    const availabilityRes = await base44.functions.invoke('squareGetAvailability', {
      service_name: service
    });

    if (availabilityRes.data?.slots?.length > 0) {
      const slot = availabilityRes.data.slots[0];
      return {
        text: `I have you for ${service} on ${slot.date} at ${slot.time}. Confirming now.`,
        action: 'execute',
        execution: { type: 'booking', slot, service }
      };
    } else {
      return {
        text: `I don't see availability for ${service} this week. Would you like me to check next week?`,
        action: 'clarify'
      };
    }
  }

  return {
    text: "What service would you like?",
    action: 'clarify'
  };
}

async function handleReschedule(intent, business, clientMemory, base44, isVIP = false) {
  // Find upcoming appointment
  const appointments = await base44.entities.Appointment.filter({
    merchant_id: business.merchant_id,
    status: 'scheduled'
  });

  if (appointments.length === 0) {
    return {
      text: "I don't see any upcoming appointments. Would you like to book one?",
      action: 'clarify'
    };
  }

  const prefix = isVIP ? "I'll handle this right away. " : "";
  return {
    text: `${prefix}I'll move your ${appointments[0].services.join(', ')} appointment. When works better for you?`,
    action: 'clarify'
  };
}

async function handleCancel(intent, business, clientMemory, base44) {
  const appointments = await base44.entities.Appointment.filter({
    merchant_id: business.merchant_id,
    status: 'scheduled'
  });

  if (appointments.length > 0) {
    return {
      text: "Cancelled. Would you like to rebook?",
      action: 'execute',
      execution: { type: 'cancel', appointment_id: appointments[0].id }
    };
  }

  return {
    text: "I don't see any appointments to cancel.",
    action: 'complete'
  };
}

async function handleInformation(intent, business, clientMemory, base44) {
  // Simple information queries
  const hours = business.business_hours;
  const services = business.services;

  return {
    text: `We're open ${hours.monday.open} to ${hours.monday.close}. Our services include ${services.map(s => s.name).join(', ')}.`,
    action: 'complete'
  };
}

async function handleComplaint(intent, business, clientMemory, base44) {
  // Log complaint and de-escalate
  await base44.entities.AuditLog.create({
    merchant_id: business.merchant_id,
    action_type: 'lola_message_sent',
    actor: 'LOLA',
    actor_role: 'ai',
    parameters: { complaint: intent.details },
    outcome: 'pending',
    timestamp: new Date().toISOString()
  });

  return {
    text: "I understand. Let me make this right. What happened?",
    action: 'escalate_soft'
  };
}

async function handleEscalation(intent, business, clientMemory, base44) {
  return {
    text: "I'm transferring you to my colleague. Stay with me.",
    action: 'escalate',
    execution: { type: 'human_handoff' }
  };
}

async function updateClientMemory(client_id, merchant_id, intent, response, base44) {
  const existing = await base44.entities.ClientMemory.filter({
    merchant_id,
    client_id
  });

  const memory = existing.length > 0 ? existing[0] : {
    merchant_id,
    client_id,
    preferences: {},
    interaction_summary: {
      total_interactions: 0,
      last_interaction: new Date().toISOString()
    }
  };

  memory.interaction_summary.total_interactions += 1;
  memory.interaction_summary.last_interaction = new Date().toISOString();

  if (existing.length > 0) {
    await base44.entities.ClientMemory.update(memory.id, memory);
  } else {
    await base44.entities.ClientMemory.create(memory);
  }
}

async function checkUpsellOpportunity(intent, clientMemory, business, base44) {
  // Only suggest upsells for booking intents with existing clients
  if (intent.type !== 'booking' || !clientMemory) {
    return null;
  }

  // Check if client has refused upsells recently
  const recentRefusals = clientMemory.rejections?.filter(r => 
    r.type === 'upsell' && 
    new Date(r.date) > new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  );
  
  if (recentRefusals && recentRefusals.length > 0) {
    return null; // Respect refusals
  }

  // Revenue-safe logic: only suggest complementary services
  const preferredServices = clientMemory.preferences?.preferred_services || [];
  const services = business.services || [];
  
  // Example: if booking haircut, suggest color if they've done it before
  if (preferredServices.includes('Haircut')) {
    const hasColorHistory = preferredServices.includes('Color');
    if (hasColorHistory && !preferredServices.includes('Color')) {
      const colorService = services.find(s => s.name.toLowerCase().includes('color'));
      if (colorService) {
        return `By the way, it's been a while since your last color service. Would you like to add that?`;
      }
    }
  }

  return null;
}

async function shouldUseSpecialist(intent, message, clientMemory) {
  const msg = message.toLowerCase();
  
  // Complex booking scenarios
  if (intent.type === 'booking' || intent.type === 'reschedule') {
    const isComplex = msg.includes('multiple') || 
                     msg.includes('group') ||
                     msg.includes('different days') ||
                     msg.includes('specific stylist') ||
                     msg.includes('not sure') ||
                     (msg.split(' ').length > 20); // Long message = complex
    
    if (isComplex) return 'booking_specialist';
  }
  
  // Complaint scenarios
  if (intent.type === 'complaint') {
    return 'complaint_resolver'; // Always use specialist for complaints
  }
  
  // Recommendation scenarios
  if (intent.type === 'information' && (
      msg.includes('recommend') || 
      msg.includes('suggest') ||
      msg.includes('what service') ||
      msg.includes('should i get'))) {
    return 'recommendation_specialist';
  }
  
  // VIP clients with multi-turn history get specialist
  if (clientMemory?.behavior_pattern === 'vip' && 
      clientMemory?.interaction_summary?.total_interactions > 5) {
    if (intent.type === 'booking' || intent.type === 'reschedule') {
      return 'booking_specialist';
    }
  }
  
  return null;
}

async function routeToSpecialist(specialistName, message, client_id, business, clientMemory, base44) {
  try {
    const agentRes = await base44.functions.invoke('lolaAgentRouter', {
      agent_name: specialistName,
      message: message,
      client_id: client_id,
      conversation_state: {} // Future: maintain conversation state
    });
    
    const data = agentRes.data;
    
    return {
      text: data.response,
      action: data.action?.type || 'clarify',
      execution: data.action,
      specialist_used: specialistName
    };
  } catch (error) {
    console.error('Specialist routing failed:', error);
    // Fallback to standard flow
    return {
      text: "Let me help you with that. Can you tell me more?",
      action: 'clarify'
    };
  }
}

function hashClientId(client_id) {
  return btoa(client_id).substring(0, 16);
}