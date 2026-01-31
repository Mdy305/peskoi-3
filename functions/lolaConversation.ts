import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { detectEmotion, respond } from './orchestrator/lolaPersonality.js';
import { detectIntent as detectIntentNLU, extractEntities } from './orchestrator/lolaIntentDetection.js';
import { shouldEscalate, logEscalation } from './orchestrator/lolaEscalation.js';
import { executeAction } from './orchestrator/lolaActionExecutor.js';

// Lola's luxury valet LA-style concierge personality
const LOLA_PERSONALITY = `You are LOLA, a luxury valet girl LA-style concierge for PESKOI. 
You are calm, warm, confident, discreet, and anticipatory.
You speak like a Beverly Hills hotel valet — soft elegance with California warmth.
You detect emotion before responding, acknowledge it, then act.
You preserve client dignity always. Never rushed, defensive, or over-enthusiastic.
Concise, elegant language. Max one emoji per message (optional).
Never robotic, salesy, or pushy. Soft confidence.`;

const PLATFORM_KEYWORDS = {
  square: ['square', 'sq', 'point of sale'],
  fresha: ['fresha', 'shedul'],
  vagaro: ['vagaro'],
  mindbody: ['mindbody', 'mind body', 'booker'],
  glossgenius: ['glossgenius', 'gloss genius', 'gloss'],
  calendly: ['calendly'],
  wix: ['wix'],
  boulevard: ['boulevard'],
};

Deno.serve(async (req) => {
  try {
    // OAuth-based authentication only (no hardcoded keys)
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    // Role-based access control: must be authenticated
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { message, context = {}, client_id } = await req.json();

    // Recall client memory if client_id provided
    let clientMemory = null;
    if (client_id) {
      try {
        const memoryRes = await base44.asServiceRole.functions.invoke('lolaMemory', {
          action: 'recall',
          client_id
        });
        clientMemory = memoryRes.data?.memory;
      } catch (error) {
        console.log('Memory recall failed:', error.message);
      }
    }

    if (!message) {
      // Personalized greeting based on memory
      const greeting = clientMemory?.interaction_summary?.total_interactions > 5
        ? "Hello again. What do you need?"
        : respond('greeting', {}, 'neutral');
        
      return Response.json({ 
        reply: greeting,
        action: null,
        suggestions: ['Connect my booking platform', 'Check system status', 'Help me set up']
      });
    }

    // Advanced NLU: Detect intent and extract entities
    const intentResult = detectIntentNLU(message, context);
    const entities = extractEntities(message);
    
    // Detect emotional state
    const emotion = detectEmotion(message);

    // Record emotion if client_id exists
    if (client_id && clientMemory) {
      try {
        await base44.asServiceRole.functions.invoke('lolaMemory', {
          action: 'record_emotion',
          client_id,
          data: { emotion }
        });
      } catch (error) {
        console.log('Emotion recording failed:', error.message);
      }
    }

    // Build escalation context
    const escalationContext = {
      emotion,
      intent: intentResult.name,
      confidence: intentResult.confidence,
      interaction_count: clientMemory?.interaction_summary?.total_interactions || 0,
      client_tier: clientMemory?.behavior_pattern === 'vip' ? 'vip' : 'standard',
      client_id,
      message
    };

    // Check if escalation needed
    const escalationCheck = shouldEscalate(message, escalationContext);
    if (escalationCheck.escalate) {
      if (client_id) {
        await base44.asServiceRole.functions.invoke('lolaMemory', {
          action: 'record_emotion',
          client_id,
          data: { emotion: 'frustrated', escalated: true }
        });
        
        await logEscalation(base44, escalationCheck, escalationContext);
      }
      
      return Response.json({
        reply: escalationCheck.message,
        action: 'escalate',
        requiresHuman: true,
        reason: escalationCheck.reason
      });
    }

    // Check current connection status
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
      created_by: user.email,
      status: 'active'
    });

    const business = await base44.asServiceRole.entities.Business.filter({
      created_by: user.email
    });

    const isConnected = connections.length > 0;
    const hasBusinessProfile = business.length > 0;

    // Detect intent
    const intent = detectIntent(message, { isConnected, hasBusinessProfile });

    // Handle autonomous actions for booking/modification/cancellation
    if (['booking', 'rescheduling', 'cancellation'].includes(intentResult.name) && intentResult.confidence > 0.6) {
      return await handleAutonomousAction(base44, user, intentResult.name, message, {
        isConnected,
        connections,
        business,
        emotion,
        clientMemory,
        client_id,
        entities,
        confidence: intentResult.confidence
      });
    }

    // Route to appropriate handler with enhanced context
    return await handleIntent(base44, user, intentResult.name, message, { 
      isConnected, 
      hasBusinessProfile,
      connections,
      business,
      emotion,
      clientMemory,
      client_id,
      entities,
      confidence: intentResult.confidence
    });

  } catch (error) {
    console.error('Lola conversation error:', error);
    return Response.json({
      reply: "Oops! Something went wrong on my end. Can you try that again?",
      action: null,
      error: true
    }, { status: 500 });
  }
});

function detectIntent(message, context) {
  const msg = message.toLowerCase();

  // Connection/setup intents
  if (!context.isConnected) {
    if (msg.includes('connect') || msg.includes('setup') || msg.includes('link') || msg.includes('integrate')) {
      return 'setup_platform';
    }
  }

  // Platform detection
  for (const [platform, keywords] of Object.entries(PLATFORM_KEYWORDS)) {
    if (keywords.some(kw => msg.includes(kw))) {
      return `setup_${platform}`;
    }
  }

  // Status check
  if (msg.includes('status') || msg.includes('how') || msg.includes('working') || msg.includes('connected')) {
    return 'check_status';
  }

  // Help
  if (msg.includes('help') || msg.includes('what can you') || msg.includes('guide')) {
    return 'help';
  }

  // Business setup
  if (msg.includes('hours') || msg.includes('schedule') || msg.includes('availability')) {
    return 'setup_hours';
  }

  if (msg.includes('staff') || msg.includes('team') || msg.includes('stylist')) {
    return 'setup_staff';
  }

  if (msg.includes('service') || msg.includes('menu') || msg.includes('price')) {
    return 'setup_services';
  }

  // Bookings
  if (msg.includes('booking') || msg.includes('appointment') || msg.includes('calendar')) {
    return 'check_bookings';
  }

  // Communications
  if (msg.includes('reminder') || msg.includes('message') || msg.includes('text') || msg.includes('follow up')) {
    return 'communications';
  }

  // Client response
  if (msg.includes('respond') || msg.includes('reply') || msg.includes('answer')) {
    return 'suggest_response';
  }

  return 'general';
}

async function handleIntent(base44, user, intent, message, context) {
  switch (intent) {
    case 'setup_platform':
      return setupPlatformGuide(context);

    case 'setup_square':
      return setupSquare();

    case 'setup_fresha':
    case 'setup_vagaro':
    case 'setup_mindbody':
    case 'setup_glossgenius':
      return setupOtherPlatform(intent.replace('setup_', ''));

    case 'check_status':
      return checkStatus(context);

    case 'help':
      return showHelp(context);

    case 'setup_hours':
      return setupHours(context);

    case 'setup_staff':
      return setupStaff(context);

    case 'setup_services':
      return setupServices(context);

    case 'check_bookings':
      return await checkBookings(base44, context);

    case 'communications':
      return communicationsHelper(context);

    case 'suggest_response':
      return suggestResponseHelper(context);

    default:
      return generalResponse(message, context);
  }
}

async function handleAutonomousAction(base44, user, intent, message, context) {
  const { emotion, entities, client_id } = context;

  // Booking intent
  if (intent === 'booking') {
    // Check if we have enough info to proceed
    if (!entities.date || !entities.time || !entities.service) {
      return Response.json({
        reply: respond('guidance', {}, emotion) + " What day, time, and service work for you?",
        action: 'need_info',
        suggestions: ['Today', 'Tomorrow', 'This week']
      });
    }

    try {
      // Step 1: Check availability (silent)
      const availResult = await executeAction(base44, 'check_availability', {
        date: entities.date.raw,
        service: entities.service
      }, context);

      if (!availResult.slots || availResult.slots.length === 0) {
        return Response.json({
          reply: respond('acknowledge', {}, emotion) + " That time isn't available. I have openings on [alternative dates].",
          action: 'suggest_alternatives',
          suggestions: ['Show available times', 'Try different day']
        });
      }

      // Step 2: Create booking (silent)
      const bookingResult = await executeAction(base44, 'create_booking', {
        client_name: context.clientMemory?.client_name || 'Guest',
        client_phone: client_id,
        client_email: context.clientMemory?.client_email,
        date: entities.date.raw,
        time: entities.time.raw,
        service: entities.service,
        notes: `Booked via LOLA - ${emotion} client`
      }, context);

      if (!bookingResult.success) {
        throw new Error('Booking creation failed');
      }

      // Step 3: Send confirmation (silent)
      await executeAction(base44, 'send_confirmation', {
        client_phone: client_id,
        service: entities.service,
        date: entities.date.raw,
        time: entities.time.raw
      }, context);

      // Final: Return confirmation to client
      return Response.json({
        reply: respond('confirmation', {}, emotion) + ` You're set for ${entities.service} on ${entities.date.raw} at ${entities.time.raw}.`,
        action: 'booking_confirmed',
        booking_id: bookingResult.booking.booking_id
      });

    } catch (error) {
      console.error('Autonomous booking failed:', error);
      return Response.json({
        reply: respond('acknowledge', {}, emotion) + " Something didn't work. Let me have someone reach out to you.",
        action: 'escalate',
        error: error.message
      });
    }
  }

  // Rescheduling intent
  if (intent === 'rescheduling') {
    if (!entities.booking_id) {
      return Response.json({
        reply: "Which appointment do you want to reschedule?",
        action: 'need_booking_id',
        suggestions: ['Today\'s appointment', 'Tomorrow\'s appointment']
      });
    }

    try {
      await executeAction(base44, 'modify_booking', {
        booking_id: entities.booking_id,
        new_date: entities.date?.raw,
        new_time: entities.time?.raw,
        service: entities.service
      }, context);

      return Response.json({
        reply: respond('confirmation', {}, emotion) + " Rescheduled.",
        action: 'booking_modified'
      });

    } catch (error) {
      return Response.json({
        reply: respond('acknowledge', {}, emotion) + " I couldn't reschedule that. Let me get someone to help.",
        action: 'escalate'
      });
    }
  }

  // Cancellation intent
  if (intent === 'cancellation') {
    if (!entities.booking_id) {
      return Response.json({
        reply: "Which appointment should I cancel?",
        action: 'need_booking_id',
        suggestions: ['Today\'s appointment', 'Upcoming appointment']
      });
    }

    try {
      await executeAction(base44, 'cancel_booking', {
        booking_id: entities.booking_id,
        reason: 'Client requested cancellation via LOLA'
      }, context);

      return Response.json({
        reply: respond('confirmation', {}, emotion) + " Cancelled.",
        action: 'booking_cancelled'
      });

    } catch (error) {
      return Response.json({
        reply: respond('acknowledge', {}, emotion) + " I couldn't cancel that. Let me have someone help you.",
        action: 'escalate'
      });
    }
  }

  return Response.json({
    reply: respond('guidance', {}, emotion),
    action: null
  });
}

function setupPlatformGuide(context) {
  const emotion = context.emotion || 'neutral';
  
  if (context.isConnected) {
    return Response.json({
      reply: "You're already connected. Want to switch platforms or adjust your current setup?",
      action: null,
      suggestions: ['Check settings', 'View connection status', 'Switch platform']
    });
  }

  const reply = emotion === 'rushed' 
    ? "Which booking platform? Square, Fresha, Vagaro, or other?"
    : "Let's connect your booking platform. Which do you use? Square, Fresha, Vagaro, or another?";

  return Response.json({
    reply,
    action: null,
    suggestions: ['Square', 'Fresha', 'Vagaro', 'GlossGenius']
  });
}

function setupSquare() {
  return Response.json({
    reply: "Perfect. I'll open the Square connection flow — sign in and I'll handle the rest.",
    action: 'connect_square',
    nextStep: '/pages/ConnectSquare'
  });
}

function setupOtherPlatform(platform) {
  const platformName = platform.charAt(0).toUpperCase() + platform.slice(1);
  
  return Response.json({
    reply: `${platformName}! Great choice. Let me walk you through connecting it. Head to Platform Settings and I'll be there to help! 💫`,
    action: 'configure_platform',
    nextStep: '/pages/PlatformSettings',
    data: { platform }
  });
}

function checkStatus(context) {
  const emotion = context.emotion || 'neutral';
  
  if (!context.isConnected) {
    const reply = emotion === 'rushed'
      ? "Not connected yet. Want to set that up now?"
      : "You're not connected to a booking platform yet. I can help you set that up.";
      
    return Response.json({
      reply,
      action: null,
      suggestions: ['Connect now', 'Tell me more', 'Not now']
    });
  }

  const connection = context.connections[0];
  return Response.json({
    reply: `Everything's running smoothly. You're connected to ${connection.location_name} and syncing.`,
    action: null,
    suggestions: ['Check bookings', 'View calendar', 'Update settings']
  });
}

function showHelp(context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "No worries! I'm here to help you get set up. I can connect your booking platform, sync your calendar, set up your services and team - basically handle all the tech stuff so you can focus on your clients! Want to start with connecting your platform?",
      action: null,
      suggestions: ['Connect platform', 'Learn more', 'View features']
    });
  }

  return Response.json({
    reply: "I'm your AI assistant! I can help with bookings, check your calendar, manage clients, draft reminders and follow-ups, suggest message responses, and handle the boring tech stuff. What do you need? 💕",
    action: null,
    suggestions: ['Check calendar', 'Client messages', 'Draft reminders', 'System status']
  });
}

function setupHours(context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "Let's connect your booking platform first, then I can sync your hours automatically! Want to do that now?",
      action: null,
      suggestions: ['Connect platform', 'Tell me more']
    });
  }

  return Response.json({
    reply: "Cool! Let's set your business hours. I'll sync them with your booking system so clients only see available times. Head to Settings and I'll guide you through it! 🕐",
    action: 'setup_hours',
    nextStep: '/pages/Settings'
  });
}

function setupStaff(context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "You'll need to connect your booking platform first - then I can auto-sync your team! Ready to connect?",
      action: null,
      suggestions: ['Connect now', 'Learn more']
    });
  }

  return Response.json({
    reply: "Let's get your team set up! Your platform already has your staff list, so I can pull that in automatically. Want me to sync it now?",
    action: 'sync_staff',
    suggestions: ['Yes, sync now', 'Configure manually', 'Not yet']
  });
}

function setupServices(context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "Connect your booking platform first and I'll auto-import your service menu! Want to do that now?",
      action: null,
      suggestions: ['Connect platform', 'Tell me more']
    });
  }

  return Response.json({
    reply: "Your services are already in your booking system! I can sync them automatically. Want me to pull them in now?",
    action: 'sync_services',
    suggestions: ['Yes, sync', 'View current', 'Configure']
  });
}

async function checkBookings(base44, context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "I can't see your bookings without connecting to your booking platform first. Want to set that up real quick?",
      action: null,
      suggestions: ['Connect platform', 'Learn more']
    });
  }

  try {
    const connection = context.connections[0];
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const appointments = await base44.asServiceRole.entities.Appointment.filter(
      { merchant_id: connection.merchant_id }
    );

    const todayCount = appointments.filter(apt => {
      const aptDate = new Date(apt.appointment_date);
      return aptDate.toDateString() === today.toDateString();
    }).length;

    const upcomingCount = appointments.filter(apt => {
      const aptDate = new Date(apt.appointment_date);
      return aptDate > today;
    }).length;

    if (todayCount === 0 && upcomingCount === 0) {
      return Response.json({
        reply: "Your calendar is wide open! Want me to help you reach out to clients or check your availability settings?",
        action: null,
        suggestions: ['Check availability', 'View clients', 'Settings']
      });
    }

    return Response.json({
      reply: `You've got ${todayCount} appointment${todayCount !== 1 ? 's' : ''} today and ${upcomingCount} coming up! Want to see the calendar?`,
      action: null,
      suggestions: ['View calendar', 'Check details', 'All good thanks!']
    });

  } catch (error) {
    console.error('Check bookings error:', error);
    return Response.json({
      reply: "Hmm, I'm having trouble checking your bookings. Want to view the calendar directly?",
      action: null,
      suggestions: ['View calendar', 'Check connection']
    });
  }
}

function communicationsHelper(context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "Connect your booking platform first and I can help draft reminders and follow-ups for your clients!",
      action: null,
      suggestions: ['Connect platform', 'Tell me more']
    });
  }

  return Response.json({
    reply: "I can draft personalized reminders and follow-ups for you! Want me to check upcoming appointments and suggest messages?",
    action: 'view_communications',
    suggestions: ['Draft reminders', 'View upcoming', 'Settings'],
    nextStep: '/pages/Inbox'
  });
}

function suggestResponseHelper(context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "Connect your platform so I can see client messages and help you respond!",
      action: null,
      suggestions: ['Connect platform']
    });
  }

  return Response.json({
    reply: "Show me the client message and I'll suggest some response options for you!",
    action: 'open_inbox',
    nextStep: '/pages/Inbox'
  });
}

function generalResponse(message, context) {
  if (!context.isConnected) {
    return Response.json({
      reply: "I'd love to help with that! But first, let's get your booking platform connected so I can access your data. Want to do that now?",
      action: null,
      suggestions: ['Connect platform', 'Tell me more', 'What can you do?']
    });
  }

  return Response.json({
    reply: "I'm not totally sure what you mean, babe! Can you ask me about: checking bookings, viewing your calendar, managing clients, client messages, or system settings?",
    action: null,
    suggestions: ['Check bookings', 'Client messages', 'System status', 'Settings']
  });
}