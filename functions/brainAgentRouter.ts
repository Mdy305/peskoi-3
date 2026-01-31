import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

/**
 * PESKOI Brain Agent Router
 * Routes intent → specialized agent → proposal
 * NEVER auto-executes. Always returns proposal.
 */

// Premium features (require subscription)
const PREMIUM_FEATURES = ['inbox', 'call', 'marketing'];

// Forbidden auto-actions (MUST require owner confirmation)
const FORBIDDEN_AUTO_ACTIONS = [
  'send_message',
  'run_campaign',
  'charge_client',
  'modify_booking',
  'place_call',
  'send_blast',
  'execute_automation'
];

export async function routeToAgent(intent, base44, user) {
  const isPremium = PREMIUM_FEATURES.includes(intent.domain);

  switch (intent.domain) {
    case 'booking':
      return await BookingAgent(intent, base44, user);
    
    case 'inbox':
      return await InboxAgent(intent, base44, user, isPremium);
    
    case 'call':
      return await CallAgent(intent, base44, user, isPremium);
    
    case 'marketing':
      return await MarketingAgent(intent, base44, user, isPremium);
    
    case 'feedback':
      return await FeedbackAgent(intent, base44, user);
    
    case 'inventory':
      return await InventoryAgent(intent, base44, user);
    
    case 'system':
    default:
      return await SystemAgent(intent, base44, user);
  }
}

// === AGENT: BOOKING ===
async function BookingAgent(intent, base44, user) {
  try {
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      status: 'active',
      created_by: user.email
    });

    if (connections.length === 0) {
      return createProposal('alert', 'Square not connected. Bookings blocked.', 'ConnectSquare', false);
    }

    const connection = connections[0];
    const appointments = await base44.asServiceRole.entities.Appointment.filter(
      { merchant_id: connection.merchant_id },
      '-appointment_date',
      50
    );

    const conflicts = detectConflicts(appointments);

    if (conflicts > 0) {
      return createProposal(
        'warning',
        `${conflicts} scheduling conflicts detected. Review calendar to prevent double-bookings.`,
        'Calendar',
        true
      );
    }

    return createProposal('idle', 'Booking system healthy. No conflicts detected.', null, false);

  } catch (error) {
    return createProposal('alert', 'Unable to analyze bookings.', 'SystemStatus', false);
  }
}

// === AGENT: INBOX ===
async function InboxAgent(intent, base44, user, isPremium) {
  if (!isPremium) {
    return createProposal('thinking', 'Inbox analysis available with premium.', null, false, true);
  }

  try {
    const messages = await base44.asServiceRole.entities.ConversationMessage.filter(
      { read: false },
      '-sent_at',
      20
    );

    if (messages.length === 0) {
      return createProposal('idle', 'All messages answered.', null, false);
    }

    return createProposal(
      'alert',
      `${messages.length} unanswered messages across channels.`,
      'AIAssistant',
      true,
      true
    );

  } catch (error) {
    return createProposal('thinking', 'Unable to check messages.', null, false);
  }
}

// === AGENT: CALL ===
async function CallAgent(intent, base44, user, isPremium) {
  if (!isPremium) {
    return createProposal('thinking', 'Call analysis available with premium.', null, false, true);
  }

  try {
    const calls = await base44.asServiceRole.entities.CallLog.filter(
      { status: 'missad' },
      '-created_date',
      10
    );

    if (calls.length === 0) {
      return createProposal('idle', 'No missed calls.', null, false);
    }

    return createProposal(
      'alert',
      `${calls.length} missed calls detected. Consider callback or AI agent.`,
      'CallCenter',
      true,
      true
    );

  } catch (error) {
    return createProposal('thinking', 'Unable to analyze calls.', null, false);
  }
}

// === AGENT: MARKETING ===
async function MarketingAgent(intent, base44, user, isPremium) {
  if (!isPremium) {
    return createProposal('thinking', 'Marketing intelligence available with premium.', null, false, true);
  }

  try {
    const atRiskClients = await base44.asServiceRole.entities.ClientRetentionAnalysis.filter(
      { risk_level: 'high' },
      '-last_visit',
      10
    );

    if (atRiskClients.length < 3) {
      return createProposal('idle', 'Client retention healthy.', null, false);
    }

    return createProposal(
      'thinking',
      `${atRiskClients.length} clients at risk of churn. Review outreach opportunities.`,
      'ProactiveOutreach',
      true,
      true
    );

  } catch (error) {
    return createProposal('thinking', 'Unable to analyze retention.', null, false);
  }
}

// === AGENT: FEEDBACK ===
async function FeedbackAgent(intent, base44, user) {
  try {
    const negativeReviews = await base44.asServiceRole.entities.ReputationEvent.filter(
      { sentiment: 'negative' },
      '-created_date',
      5
    );

    if (negativeReviews.length === 0) {
      return createProposal('idle', 'No negative feedback detected.', null, false);
    }

    return createProposal(
      'warning',
      `${negativeReviews.length} negative reviews detected. Consider follow-up.`,
      'ReputationManager',
      true
    );

  } catch (error) {
    return createProposal('thinking', 'Unable to analyze feedback.', null, false);
  }
}

// === AGENT: INVENTORY ===
async function InventoryAgent(intent, base44, user) {
  try {
    const lowStock = await base44.asServiceRole.entities.InventoryInsight.filter(
      { status: 'low' },
      '-analysis_date',
      5
    );

    if (lowStock.length === 0) {
      return createProposal('idle', 'Inventory levels healthy.', null, false);
    }

    return createProposal(
      'info',
      `${lowStock.length} products running low. Review reorder suggestions.`,
      'Products',
      true
    );

  } catch (error) {
    return createProposal('thinking', 'Unable to check inventory.', null, false);
  }
}

// === AGENT: SYSTEM ===
async function SystemAgent(intent, base44, user) {
  try {
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      status: 'active',
      created_by: user.email
    });

    if (connections.length === 0) {
      return createProposal('alert', 'Square not connected.', 'ConnectSquare', false);
    }

    const errors = await base44.asServiceRole.entities.ErrorLog.filter(
      { resolved: false },
      '-timestamp',
      5
    );

    if (errors.length > 0) {
      return createProposal(
        'warning',
        `${errors.length} unresolved system errors.`,
        'SystemStatus',
        true
      );
    }

    return createProposal('idle', 'All systems operational.', null, false);

  } catch (error) {
    return createProposal('alert', 'System health check failed.', 'SystemStatus', false);
  }
}

// === HELPERS ===

function createProposal(state, message, actionPage, requiresConfirmation, premiumRequired = false) {
  return {
    state,
    message,
    action: actionPage ? { label: 'Review', page: actionPage } : null,
    requiresConfirmation,
    premiumRequired
  };
}

function detectConflicts(appointments) {
  let conflicts = 0;
  const slots = {};

  for (const apt of appointments) {
    const key = `${apt.appointment_date}_${apt.appointment_time}_${apt.stylist}`;
    if (slots[key]) {
      conflicts++;
    } else {
      slots[key] = true;
    }
  }

  return conflicts;
}

// === DENO ENDPOINT ===

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { intent } = await req.json();

    if (!intent || !intent.domain) {
      return Response.json({ error: 'Invalid intent' }, { status: 400 });
    }

    const proposal = await routeToAgent(intent, base44, user);

    return Response.json({
      proposal,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    return Response.json({
      error: error.message
    }, { status: 500 });
  }
});