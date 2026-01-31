// PESKOI — Unified Brain Entry Point
// This file is the ONLY public Brain interface

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Permission guard - what Brain can and cannot do
function hasPermission(eventType) {
  const forbidden = [
    'PAYMENT_CHANGE',
    'PRICE_UPDATE',
    'CREDENTIAL_MODIFY',
    'BILLING_CHANGE',
    'AUTO_EXECUTE_CAMPAIGN',
    'AUTO_SEND_BLAST'
  ];
  return !forbidden.includes(eventType);
}

// Classify intent from natural language
async function classifyIntent(text) {
  const patterns = {
    status: /what'?s happening|status|anything broken|system|check|healthy|bookings/i,
    fix_square: /fix square|reconnect square|square issue|connection/i,
    booking_analysis: /why no bookings|optimize calendar|fill gaps|booking|appointments/i,
    inbox: /messages|inbox|conversations|chat|reply/i,
    diagnostics: /what'?s broken|diagnose|check system|issues|errors/i,
    help: /help|what can you do|commands/i
  };

  for (const [domain, pattern] of Object.entries(patterns)) {
    if (pattern.test(text)) {
      return { domain, text };
    }
  }

  return { domain: 'unknown', text };
}

// Route to appropriate agent
async function routeAgent(intent, base44, user) {
  switch (intent.domain) {
    case 'status':
      return await handleStatus(base44, user);
    
    case 'fix_square':
      return await handleFixSquare(base44, user);
    
    case 'booking_analysis':
      return await handleBookingAnalysis(base44, user);
    
    case 'inbox':
      // Check if user wants summary or full inbox
      if (intent.text.toLowerCase().includes('summary')) {
        const messages = await base44.asServiceRole.entities.ConversationMessage.filter(
          { direction: 'inbound', read: false },
          '-sent_at',
          50
        );
        return {
          state: 'ready',
          message: `You have ${messages.length} unread messages across channels.`,
          proposedAction: { page: 'Inbox', label: 'View Inbox' },
          requiresConfirmation: false,
          data: { unreadCount: messages.length }
        };
      }
      return {
        state: 'ready',
        message: 'View your unified inbox for messages across all channels.',
        proposedAction: { page: 'Inbox', label: 'Open Inbox' },
        requiresConfirmation: false
      };
    
    case 'diagnostics':
      return await handleDiagnostics(base44, user);
    
    case 'help':
      return {
        state: 'ready',
        message: 'I can check system status, diagnose issues, analyze bookings, or access your inbox.',
        proposedAction: null,
        requiresConfirmation: false
      };
    
    default:
      return {
        state: 'ready',
        message: 'Command not recognized. Try: "Status", "Check bookings", "Inbox", or "Help".',
        proposedAction: null,
        requiresConfirmation: false
      };
  }
}

// Agent handlers
async function handleStatus(base44, user) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    status: 'active',
    created_by: user.email 
  });

  if (connections.length === 0) {
    return {
      state: 'error',
      message: 'Square is not connected. This blocks bookings and availability.',
      proposedAction: { page: 'ConnectSquare', label: 'Connect Square' },
      requiresConfirmation: false
    };
  }

  const connection = connections[0];
  const appointments = await base44.asServiceRole.entities.Appointment.filter(
    { merchant_id: connection.merchant_id },
    '-appointment_date',
    5
  );

  if (appointments.length === 0) {
    return {
      state: 'ready',
      message: 'No recent appointments. Square is connected but idle.',
      proposedAction: null,
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: 'Everything is running normally. Square is connected and syncing.',
    proposedAction: null,
    requiresConfirmation: false
  };
}

async function handleFixSquare(base44, user) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    created_by: user.email 
  });

  if (connections.length === 0) {
    return {
      state: 'error',
      message: 'Square is not connected. I can guide you through connecting it now.',
      proposedAction: { page: 'ConnectSquare', label: 'Connect Square' },
      requiresConfirmation: false
    };
  }

  const connection = connections[0];
  if (connection.status !== 'active') {
    return {
      state: 'error',
      message: 'Square authorization expired. Reconnect to restore sync.',
      proposedAction: { page: 'ConnectSquare', label: 'Reconnect Square' },
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: 'Square connection is active. No issues detected.',
    proposedAction: null,
    requiresConfirmation: false
  };
}

async function handleBookingAnalysis(base44, user) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    status: 'active',
    created_by: user.email 
  });

  if (connections.length === 0) {
    return {
      state: 'error',
      message: 'Cannot analyze bookings without Square connection.',
      proposedAction: { page: 'ConnectSquare', label: 'Connect Square' },
      requiresConfirmation: false
    };
  }

  const connection = connections[0];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const appointments = await base44.asServiceRole.entities.Appointment.filter(
    { merchant_id: connection.merchant_id },
    '-appointment_date',
    20
  );

  const upcomingCount = appointments.filter(apt => {
    const aptDate = new Date(apt.appointment_date);
    return aptDate >= today;
  }).length;

  if (upcomingCount === 0) {
    return {
      state: 'warning',
      message: 'No bookings scheduled. Check availability settings or reach out to recent clients.',
      proposedAction: { page: 'Calendar', label: 'Review Calendar' },
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: `${upcomingCount} upcoming appointments. Booking flow is operational.`,
    proposedAction: null,
    requiresConfirmation: false
  };
}

async function handleDiagnostics(base44, user) {
  const errors = await base44.asServiceRole.entities.ErrorLog.filter(
    { resolved: false },
    '-timestamp',
    5
  );

  if (errors.length > 0) {
    return {
      state: 'error',
      message: `Recent error detected: ${errors[0].code}. Impact: ${errors[0].user_impact}.`,
      proposedAction: { page: 'SystemStatus', label: 'View Details' },
      requiresConfirmation: false
    };
  }

  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    created_by: user.email 
  });

  if (connections.length === 0) {
    return {
      state: 'error',
      message: 'Square not connected. This is blocking core functionality.',
      proposedAction: { page: 'ConnectSquare', label: 'Fix Now' },
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: 'No critical issues detected. System is operational.',
    proposedAction: null,
    requiresConfirmation: false
  };
}

// Handle system events (webhooks, errors, alerts)
async function handleSystemEvent(payload, base44, user) {
  if (!payload || !payload.type) {
    return {
      state: 'error',
      message: 'Invalid system event',
      proposedAction: null,
      requiresConfirmation: false
    };
  }

  if (!hasPermission(payload.type)) {
    return {
      state: 'error',
      message: 'Action not permitted',
      proposedAction: null,
      requiresConfirmation: false
    };
  }

  // Route system events to appropriate handlers
  // This can be expanded as needed
  return {
    state: 'ready',
    message: `System event processed: ${payload.type}`,
    proposedAction: null,
    requiresConfirmation: false
  };
}

// Main Brain entry point
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { source, text, payload } = await req.json();

    // 1. System events bypass NLP
    if (source === 'system' || source === 'webhook') {
      const result = await handleSystemEvent(payload, base44, user);
      return Response.json(result);
    }

    // 2. Classify intent from natural language
    const intent = await classifyIntent(text || '');

    // 3. Route to appropriate agent
    const result = await routeAgent(intent, base44, user);

    // 4. Return normalized output
    return Response.json({
      state: result.state || 'ready',
      message: result.message,
      proposedAction: result.proposedAction || null,
      requiresConfirmation: result.requiresConfirmation ?? true,
      premiumRequired: result.premiumRequired ?? false,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('PESKOI Brain error:', error);
    return Response.json({
      state: 'error',
      message: 'Unable to process request.',
      proposedAction: null,
      requiresConfirmation: false,
      error: error.message
    }, { status: 500 });
  }
});