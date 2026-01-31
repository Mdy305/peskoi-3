// PESKOI — Intelligent Agent Router
// Context-aware routing based on conversation history, customer value, intent complexity

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

/* =========================
   INTENT CLASSIFICATION
   ========================= */

function classifyIntent(text) {
  const normalized = text.toLowerCase();
  
  const patterns = {
    // High-priority operational
    booking: { pattern: /book|appointment|schedule|reserve|available|availability/i, priority: 'high', complexity: 'medium' },
    cancellation: { pattern: /cancel|reschedule|change appointment/i, priority: 'high', complexity: 'low' },
    
    // Customer service
    inquiry: { pattern: /question|ask|wondering|curious|tell me about/i, priority: 'medium', complexity: 'low' },
    complaint: { pattern: /problem|issue|unhappy|disappointed|wrong/i, priority: 'high', complexity: 'high' },
    
    // System monitoring
    status: { pattern: /status|happening|operational|health/i, priority: 'low', complexity: 'low' },
    conversations: { pattern: /conversation|messages|inbox|chat/i, priority: 'medium', complexity: 'low' },
    calls: { pattern: /call|phone|agent/i, priority: 'medium', complexity: 'low' },
    diagnostics: { pattern: /diagnose|system|square|errors/i, priority: 'low', complexity: 'medium' },
    
    // Data queries
    customers: { pattern: /customer|client/i, priority: 'low', complexity: 'low' },
    team: { pattern: /team|stylist|staff/i, priority: 'low', complexity: 'low' },
    services: { pattern: /service|menu|price|offer/i, priority: 'low', complexity: 'low' }
  };

  for (const [type, config] of Object.entries(patterns)) {
    if (config.pattern.test(normalized)) {
      return {
        type,
        priority: config.priority,
        complexity: config.complexity,
        originalText: text
      };
    }
  }

  return {
    type: 'unknown',
    priority: 'low',
    complexity: 'low',
    originalText: text
  };
}

/* =========================
   CONVERSATION CONTEXT
   ========================= */

async function getConversationContext(base44, customerId, channel) {
  if (!customerId) return { messageCount: 0, lastMessages: [], hasHistory: false };

  const messages = await base44.entities.ConversationMessage.filter(
    { square_customer_id: customerId, channel },
    '-sent_at',
    10
  );

  return {
    messageCount: messages.length,
    lastMessages: messages.slice(0, 3),
    hasHistory: messages.length > 0,
    lastInteraction: messages[0]?.sent_at
  };
}

/* =========================
   CUSTOMER VALUE ASSESSMENT
   ========================= */

function assessCustomerValue(squareCustomer, squareContext) {
  if (!squareCustomer) {
    return {
      tier: 'unknown',
      score: 0,
      isNew: true,
      totalSpent: 0,
      visitCount: 0
    };
  }

  // Find customer bookings
  const customerBookings = squareContext.bookings.filter(
    b => b.customerId === squareCustomer.id && b.status === 'ACCEPTED'
  );

  const visitCount = customerBookings.length;
  const createdDate = new Date(squareCustomer.createdAt);
  const daysSinceCreation = (Date.now() - createdDate.getTime()) / (1000 * 60 * 60 * 24);
  
  // Calculate value score
  let score = 0;
  score += Math.min(visitCount * 10, 50); // Up to 50 points for visits
  score += daysSinceCreation > 90 ? 20 : 0; // Long-term customer bonus
  score += visitCount > 0 && daysSinceCreation < 30 ? 15 : 0; // New active customer
  score += visitCount >= 5 ? 15 : 0; // Loyalty bonus

  // Determine tier
  let tier = 'standard';
  if (visitCount === 0) tier = 'new';
  else if (score >= 70) tier = 'vip';
  else if (score >= 40) tier = 'valued';

  return {
    tier,
    score,
    isNew: visitCount === 0,
    visitCount,
    daysSinceCreation: Math.floor(daysSinceCreation),
    lastVisit: customerBookings[0]?.startAt
  };
}

/* =========================
   AGENT SPECIALIZATION
   ========================= */

const AGENT_SPECS = {
  booking_specialist: {
    handles: ['booking', 'cancellation'],
    complexity: ['low', 'medium', 'high'],
    priority: ['high', 'medium']
  },
  customer_service: {
    handles: ['inquiry', 'complaint'],
    complexity: ['low', 'medium', 'high'],
    priority: ['high', 'medium', 'low']
  },
  system_monitor: {
    handles: ['status', 'diagnostics', 'calls', 'conversations'],
    complexity: ['low', 'medium'],
    priority: ['low', 'medium']
  },
  data_query: {
    handles: ['customers', 'team', 'services'],
    complexity: ['low'],
    priority: ['low']
  }
};

/* =========================
   ROUTE DECISION ENGINE
   ========================= */

export async function routeRequest(input, base44, user, squareContext) {
  // 1. Classify intent
  const intent = classifyIntent(input.text || '');

  // 2. Get conversation context if customer ID available
  const conversationContext = await getConversationContext(
    base44,
    input.customerId,
    input.channel || 'web'
  );

  // 3. Assess customer value from Square data
  const squareCustomer = input.customerId 
    ? squareContext.customers.find(c => c.id === input.customerId)
    : null;
  
  const customerValue = assessCustomerValue(squareCustomer, squareContext);

  // 4. Determine agent specialization
  let selectedAgent = 'data_query'; // default
  
  for (const [agent, spec] of Object.entries(AGENT_SPECS)) {
    if (spec.handles.includes(intent.type)) {
      selectedAgent = agent;
      break;
    }
  }

  // 5. Priority escalation rules
  let escalated = false;
  
  if (customerValue.tier === 'vip' && intent.priority === 'medium') {
    intent.priority = 'high';
    escalated = true;
  }
  
  if (conversationContext.hasHistory && intent.type === 'complaint') {
    intent.priority = 'high';
    escalated = true;
  }

  // 6. Build routing decision
  const routingDecision = {
    agent: selectedAgent,
    intent,
    context: {
      customer: {
        id: input.customerId,
        tier: customerValue.tier,
        score: customerValue.score,
        isNew: customerValue.isNew,
        visitCount: customerValue.visitCount
      },
      conversation: {
        hasHistory: conversationContext.hasHistory,
        messageCount: conversationContext.messageCount,
        lastInteraction: conversationContext.lastInteraction
      },
      escalated,
      timestamp: new Date().toISOString()
    }
  };

  // 7. Route to handler with enriched context
  return await executeAgent(routingDecision, base44, squareContext);
}

/* =========================
   AGENT EXECUTION
   ========================= */

async function executeAgent(decision, base44, squareContext) {
  const { agent, intent, context } = decision;

  // Booking specialist
  if (agent === 'booking_specialist') {
    if (intent.type === 'booking') {
      return await handleBookingRequest(squareContext, context);
    }
    if (intent.type === 'cancellation') {
      return await handleCancellationRequest(squareContext, context);
    }
  }

  // Customer service
  if (agent === 'customer_service') {
    if (intent.type === 'complaint') {
      return await handleComplaint(context);
    }
    return await handleInquiry(context);
  }

  // System monitor
  if (agent === 'system_monitor') {
    if (intent.type === 'status') {
      return await handleStatus(squareContext);
    }
    if (intent.type === 'conversations') {
      return await handleConversations(base44);
    }
    if (intent.type === 'calls') {
      return await handleCalls(base44);
    }
    if (intent.type === 'diagnostics') {
      return await handleDiagnostics(base44, squareContext);
    }
  }

  // Data query
  if (agent === 'data_query') {
    if (intent.type === 'customers') {
      return handleCustomers(squareContext);
    }
    if (intent.type === 'team') {
      return handleTeam(squareContext);
    }
    if (intent.type === 'services') {
      return handleServices(squareContext);
    }
  }

  return {
    state: 'ready',
    message: 'Try: "Status", "Bookings", "Conversations", or "System Health".',
    proposedAction: null,
    requiresConfirmation: false
  };
}

/* =========================
   SPECIALIZED HANDLERS
   ========================= */

async function handleBookingRequest(squareContext, context) {
  const activeTeam = squareContext.team.filter(t => t.status === 'ACTIVE');
  const activeServices = squareContext.services.filter(s => !s.isDeleted);

  if (activeServices.length === 0 || activeTeam.length === 0) {
    return {
      state: 'alert',
      message: 'Booking system not fully configured. Setup required.',
      proposedAction: { page: 'Settings', label: 'Configure' },
      requiresConfirmation: false
    };
  }

  const priority = context.customer.tier === 'vip' ? 'Priority booking' : 'Book appointment';
  
  return {
    state: 'ready',
    message: `${activeServices.length} services, ${activeTeam.length} team members available.${context.customer.tier === 'vip' ? ' VIP priority.' : ''}`,
    proposedAction: { page: 'Book', label: priority },
    requiresConfirmation: false
  };
}

async function handleCancellationRequest(squareContext, context) {
  const customerBookings = context.customer.id 
    ? squareContext.bookings.filter(b => 
        b.customerId === context.customer.id && 
        new Date(b.startAt) > new Date()
      )
    : [];

  return {
    state: 'ready',
    message: customerBookings.length > 0 
      ? `${customerBookings.length} upcoming appointment(s) found.`
      : 'No upcoming appointments to modify.',
    proposedAction: customerBookings.length > 0 
      ? { page: 'Appointments', label: 'Manage' }
      : null,
    requiresConfirmation: false
  };
}

async function handleComplaint(context) {
  return {
    state: 'alert',
    message: context.customer.tier === 'vip' 
      ? 'VIP customer issue detected. Priority escalation.'
      : 'Issue logged. Review recommended.',
    proposedAction: { page: 'Clients', label: 'View Customer' },
    requiresConfirmation: false,
    requiresAttention: true
  };
}

async function handleInquiry(context) {
  return {
    state: 'ready',
    message: context.conversation.hasHistory 
      ? 'Continuing conversation. Previous context available.'
      : 'New inquiry received.',
    proposedAction: { page: 'Inbox', label: 'Respond' },
    requiresConfirmation: false
  };
}

async function handleStatus(squareContext) {
  const upcoming = squareContext.bookings.filter(b => 
    new Date(b.startAt) > new Date() && b.status !== 'CANCELLED'
  );

  return {
    state: 'ready',
    message: `${upcoming.length} upcoming bookings. ${squareContext.customers.length} customers.`,
    proposedAction: upcoming.length > 0 ? { page: 'Appointments', label: 'View' } : null,
    requiresConfirmation: false
  };
}

async function handleConversations(base44) {
  const unread = await base44.entities.ConversationMessage.filter(
    { direction: 'inbound', read: false },
    '-sent_at',
    50
  );

  return {
    state: 'ready',
    message: `${unread.length} unread messages.`,
    proposedAction: unread.length > 0 ? { page: 'Inbox', label: 'View' } : null,
    requiresConfirmation: false,
    overlayType: 'ConversationSummary',
    overlayData: { unreadCount: unread.length }
  };
}

async function handleCalls(base44) {
  const recent = await base44.entities.CallLog.filter({}, '-created_date', 5);
  const business = await base44.entities.Business.filter({});
  
  return {
    state: 'ready',
    message: business[0]?.twilio_phone_number 
      ? `${recent.length} recent calls.`
      : 'Call agent not configured.',
    proposedAction: { page: 'CallCenter', label: 'View' },
    requiresConfirmation: false,
    overlayType: 'CallAgentStatus'
  };
}

async function handleDiagnostics(base44, squareContext) {
  const errors = await base44.entities.ErrorLog.filter(
    { resolved: false },
    '-timestamp',
    5
  );

  const issues = [];
  if (squareContext.errors?.length > 0) issues.push('Square API errors');
  if (squareContext.locations.length === 0) issues.push('No locations');
  if (errors.length > 0) issues.push(`${errors.length} unresolved errors`);

  return {
    state: issues.length > 0 ? 'alert' : 'ready',
    message: issues.length > 0 ? `Issues: ${issues.join(', ')}.` : 'All systems operational.',
    proposedAction: issues.length > 0 ? { page: 'SystemStatus', label: 'Review' } : null,
    requiresConfirmation: false,
    overlayType: 'SystemHealth'
  };
}

function handleCustomers(squareContext) {
  return {
    state: 'ready',
    message: `${squareContext.customers.length} customers.`,
    proposedAction: { page: 'Clients', label: 'View' },
    requiresConfirmation: false
  };
}

function handleTeam(squareContext) {
  const active = squareContext.team.filter(t => t.status === 'ACTIVE');
  
  return {
    state: 'ready',
    message: `${active.length} active team members.`,
    proposedAction: { page: 'Settings', label: 'Manage' },
    requiresConfirmation: false
  };
}

function handleServices(squareContext) {
  const active = squareContext.services.filter(s => !s.isDeleted);
  
  return {
    state: 'ready',
    message: `${active.length} services configured.`,
    proposedAction: { page: 'Settings', label: 'View' },
    requiresConfirmation: false
  };
}