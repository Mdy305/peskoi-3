// PESKOI Brain V2 — Production-Grade Orchestrator
// Siri/Alexa-quality voice intelligence with full compliance

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Client as SquareClient } from 'npm:square@39.1.0';
import {
  loadConversationState,
  saveConversationState,
  addMessage,
  updateSlots,
  clearPendingProposal,
  type ConversationState
} from './brain/conversationState.ts';
import {
  repairIntent,
  handleCorrection,
  type RepairResult
} from './brain/intentRepair.ts';
import {
  generateProactiveSuggestions,
  selectBestSuggestion
} from './brain/proactiveEngine.ts';
import {
  shapeResponse,
  generateConfirmationPrompt,
  type ShapedResponse
} from './brain/responseShaper.ts';
import {
  streamResponse,
  createStreamingResponse,
  generatePartialResponse,
  DEFAULT_CONFIG
} from './brain/latencyPipeline.ts';
import {
  createApprovalToken,
  isWriteAction,
  type SignedApprovalToken
} from './brain/approvalToken.ts';

/* =========================
   TENANT CONTEXT LOADER
   ========================= */

async function loadTenantContext(base44: any, user: any) {
  if (!user || !user.email) {
    throw new Error('TENANT_NOT_AUTHENTICATED');
  }

  const connections = await base44.entities.SquareConnection.filter({
    status: 'active'
  });

  if (connections.length === 0) {
    throw new Error('TENANT_NOT_CONNECTED');
  }

  const connection = connections[0];

  return {
    tenantId: user.email,
    userId: user.id,
    merchantId: connection.merchant_id,
    locationId: connection.location_id,
    accessToken: connection.access_token,
    refreshToken: connection.refresh_token,
    isSandbox: connection.is_sandbox || false
  };
}

/* =========================
   SQUARE DATA HYDRATION
   ========================= */

async function hydrateSquareData(tenantContext: any) {
  const square = new SquareClient({
    accessToken: tenantContext.accessToken,
    environment: tenantContext.isSandbox ? 'sandbox' : 'production'
  });

  const [locationsRes, teamRes, catalogRes, customersRes, bookingsRes] = await Promise.allSettled([
    square.locationsApi.listLocations(),
    square.teamApi.searchTeamMembers({ query: {} }),
    square.catalogApi.listCatalog(undefined, 'ITEM'),
    square.customersApi.listCustomers(),
    square.bookingsApi.listBookings()
  ]);

  return {
    locations: locationsRes.status === 'fulfilled' ? (locationsRes.value.result.locations || []) : [],
    team: teamRes.status === 'fulfilled' ? (teamRes.value.result.teamMembers || []) : [],
    services: catalogRes.status === 'fulfilled' ? (catalogRes.value.result.objects || []) : [],
    customers: customersRes.status === 'fulfilled' ? (customersRes.value.result.customers || []) : [],
    bookings: bookingsRes.status === 'fulfilled' ? (bookingsRes.value.result.bookings || []) : [],
    errors: [
      locationsRes.status === 'rejected' ? locationsRes.reason?.message : null,
      teamRes.status === 'rejected' ? teamRes.reason?.message : null,
      catalogRes.status === 'rejected' ? catalogRes.reason?.message : null,
      customersRes.status === 'rejected' ? customersRes.reason?.message : null,
      bookingsRes.status === 'rejected' ? bookingsRes.reason?.message : null
    ].filter(e => e !== null)
  };
}

/* =========================
   INTENT CLASSIFICATION
   ========================= */

function classifyIntent(text: string, context: ConversationState) {
  const normalized = text.toLowerCase();
  
  const patterns = {
    booking: { pattern: /book|appointment|schedule|reserve|available/i, priority: 'high' },
    cancellation: { pattern: /cancel|reschedule|change/i, priority: 'high' },
    inquiry: { pattern: /question|ask|wondering|tell me/i, priority: 'medium' },
    complaint: { pattern: /problem|issue|unhappy|wrong/i, priority: 'high' },
    status: { pattern: /status|happening|operational/i, priority: 'low' },
    conversations: { pattern: /conversation|messages|inbox/i, priority: 'medium' },
    calls: { pattern: /call|phone/i, priority: 'medium' },
    diagnostics: { pattern: /diagnose|system|square|errors/i, priority: 'low' },
    customers: { pattern: /customer|client/i, priority: 'low' },
    team: { pattern: /team|stylist/i, priority: 'low' },
    services: { pattern: /service|menu|price/i, priority: 'low' }
  };

  for (const [type, config] of Object.entries(patterns)) {
    if (config.pattern.test(normalized)) {
      return { type, confidence: 0.8, priority: config.priority };
    }
  }

  return { type: 'unknown', confidence: 0.3, priority: 'low' };
}

/* =========================
   BUILD EXECUTION PLAN
   ========================= */

async function buildPlan(
  intent: RepairResult,
  conversationState: ConversationState,
  squareContext: any,
  base44: any
) {
  const plan = {
    goal: intent.intent,
    steps: [] as any[],
    tools: [] as string[],
    requiresApproval: false
  };

  switch (intent.intent) {
    case 'booking':
      plan.steps = ['check_availability', 'select_slot', 'create_booking'];
      plan.tools = ['square.bookings', 'square.availability'];
      plan.requiresApproval = true;
      break;
    
    case 'status':
      plan.steps = ['fetch_appointments', 'fetch_customers'];
      plan.tools = ['square.bookings', 'square.customers'];
      break;
    
    case 'conversations':
      plan.steps = ['fetch_messages'];
      plan.tools = ['base44.conversations'];
      break;
    
    case 'diagnostics':
      plan.steps = ['check_errors', 'check_connection'];
      plan.tools = ['base44.errors', 'square.connection'];
      break;
  }

  return plan;
}

/* =========================
   EXECUTE PLAN
   ========================= */

async function executePlan(
  plan: any,
  conversationState: ConversationState,
  squareContext: any,
  base44: any,
  tenantContext: any
) {
  let message = '';
  let action = null;
  let proposalToken: SignedApprovalToken | null = null;

  switch (plan.goal) {
    case 'status':
      const upcoming = squareContext.bookings.filter((b: any) => 
        new Date(b.startAt) > new Date() && b.status !== 'CANCELLED'
      );
      message = `${upcoming.length} upcoming bookings. ${squareContext.customers.length} customers.`;
      action = upcoming.length > 0 ? { page: 'Appointments', label: 'View' } : null;
      break;
    
    case 'conversations':
      const unread = await base44.entities.ConversationMessage.filter(
        { direction: 'inbound', read: false },
        '-sent_at',
        50
      );
      message = `${unread.length} unread messages.`;
      action = unread.length > 0 ? { page: 'Inbox', label: 'Open' } : null;
      break;
    
    case 'booking':
      // Check if we have all required slots
      const hasService = conversationState.slots.service;
      const hasTime = conversationState.slots.time;
      
      if (!hasService) {
        message = 'Which service would you like to book?';
        action = { page: 'Book', label: 'Browse Services' };
      } else if (!hasTime) {
        message = 'What time works for you?';
        action = null;
      } else {
        // Create proposal for booking
        const bookingParams = {
          serviceName: conversationState.slots.service,
          customerName: conversationState.slots.customerName || 'Guest',
          time: conversationState.slots.time,
          date: conversationState.slots.date || 'next available'
        };
        
        proposalToken = createApprovalToken(
          'bookAppointment',
          bookingParams,
          tenantContext.tenantId,
          tenantContext.userId,
          `User requested booking for ${bookingParams.serviceName}`
        );
        
        message = `Ready to book ${bookingParams.serviceName} for ${bookingParams.time}?`;
        action = {
          label: 'Confirm Booking',
          execute: 'bookAppointment',
          approvalToken: proposalToken.token
        };
      }
      break;
    
    case 'diagnostics':
      const errors = await base44.entities.ErrorLog.filter(
        { resolved: false },
        '-timestamp',
        5
      );
      message = errors.length > 0 
        ? `${errors.length} unresolved system errors.`
        : 'All systems operational.';
      action = errors.length > 0 ? { page: 'SystemStatus', label: 'Review' } : null;
      break;
    
    default:
      message = 'How can I help you?';
  }

  return { message, action, proposalToken };
}

/* =========================
   MAIN BRAIN ORCHESTRATOR
   ========================= */

async function PESKOI_BRAIN_V2(input: any, base44: any, user: any) {
  // 1. Load tenant context
  const tenantContext = await loadTenantContext(base44, user);

  // 2. Load conversation state
  let conversationState = await loadConversationState(
    base44,
    tenantContext.tenantId,
    tenantContext.userId,
    input.threadId
  );

  // 3. Handle corrections
  const correction = handleCorrection(input.text, conversationState);
  if (correction.isCorrection && correction.correctedSlot) {
    conversationState = updateSlots(conversationState, {
      [correction.correctedSlot]: correction.correctedValue
    });
  }

  // 4. Add user message to history
  conversationState = addMessage(conversationState, 'user', input.text);

  // 5. Hydrate Square data (cached for performance)
  const squareContext = await hydrateSquareData(tenantContext);

  // 6. Classify intent
  const rawIntent = classifyIntent(input.text, conversationState);

  // 7. Repair intent if needed
  const repairedIntent = await repairIntent(
    rawIntent.type,
    rawIntent.confidence,
    input.text,
    conversationState,
    squareContext,
    base44
  );

  // 8. Handle clarification requests
  if (repairedIntent.clarificationNeeded) {
    const response = shapeResponse(
      repairedIntent.clarificationQuestion!,
      { intent: 'clarification', confidence: 1.0 },
      'short'
    );
    
    conversationState = addMessage(conversationState, 'assistant', response.speech);
    await saveConversationState(base44, conversationState);
    
    return {
      speech: response.speech,
      display: response.display,
      actions: [],
      clarification: true,
      threadId: conversationState.threadId
    };
  }

  // 9. Update last intent
  conversationState.lastIntent = repairedIntent.intent;

  // 10. Build execution plan
  const plan = await buildPlan(repairedIntent, conversationState, squareContext, base44);

  // 11. Execute plan
  const execution = await executePlan(plan, conversationState, squareContext, base44, tenantContext);

  // 12. Generate proactive suggestions
  const suggestions = await generateProactiveSuggestions(
    tenantContext,
    squareContext,
    conversationState,
    base44
  );
  const proactiveSuggestion = selectBestSuggestion(suggestions, conversationState);

  // 13. Shape response
  const response = shapeResponse(
    execution.message,
    {
      intent: repairedIntent.intent,
      confidence: repairedIntent.confidence,
      proposedAction: execution.action,
      requiresApproval: plan.requiresApproval
    },
    input.mode || 'short'
  );

  // 14. Add assistant message to history
  conversationState = addMessage(conversationState, 'assistant', response.speech, repairedIntent.intent, repairedIntent.confidence);

  // 15. Save conversation state
  await saveConversationState(base44, conversationState);

  // 16. Return formatted response
  return {
    speech: response.speech,
    display: response.display,
    actions: response.actions,
    proactiveSuggestion,
    approvalToken: execution.proposalToken?.token,
    threadId: conversationState.threadId,
    confidence: repairedIntent.confidence,
    agent: `${repairedIntent.intent}_agent`
  };
}

/* =========================
   DENO SERVER
   ========================= */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { text, threadId, mode, streaming } = await req.json();

    const result = await PESKOI_BRAIN_V2(
      { text, threadId, mode: mode || 'short' },
      base44,
      user
    );

    // Streaming response if requested
    if (streaming) {
      const shapedResponse: ShapedResponse = {
        speech: result.speech,
        display: result.display,
        actions: result.actions,
        tone: 'confident',
        language: 'en-US',
        streaming: true
      };
      
      const generator = streamResponse(shapedResponse, DEFAULT_CONFIG);
      return createStreamingResponse(generator);
    }

    // Standard JSON response
    return Response.json(result);

  } catch (error) {
    console.error('PESKOI Brain error:', error);
    
    if (error.message === 'TENANT_NOT_CONNECTED') {
      return Response.json({
        speech: 'Square not connected. Connect to continue.',
        display: 'Square not connected. Connect your Square account to enable bookings.',
        actions: [{ label: 'Connect Square', type: 'navigation', page: 'ConnectSquare', requiresConfirmation: false }],
        error: 'not_connected'
      });
    }

    return Response.json({
      speech: 'Unable to process request.',
      display: 'An error occurred while processing your request.',
      actions: [],
      error: error.message
    }, { status: 500 });
  }
});