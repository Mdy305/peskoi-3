// PESKOI — Square Data Bridge
// Ensures Square data is fetched, hydrated, verified, and injected into Brain before any AI reasoning

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Client as SquareClient } from 'npm:square@39.1.0';

/* =========================
   SQUARE CLIENT INITIALIZATION
   ========================= */

function createSquareClient(accessToken, environment = 'production') {
  return new SquareClient({
    accessToken,
    environment: environment === 'sandbox' ? 'sandbox' : 'production'
  });
}

/* =========================
   DATA HYDRATION LAYER
   ========================= */

async function hydrateSquareContext(squareClient, merchantId) {
  try {
    const [locationsRes, teamRes, catalogRes, customersRes, bookingsRes] = await Promise.allSettled([
      squareClient.locationsApi.listLocations(),
      squareClient.teamApi.searchTeamMembers({ query: {} }),
      squareClient.catalogApi.listCatalog(undefined, 'ITEM'),
      squareClient.customersApi.listCustomers(),
      squareClient.bookingsApi.listBookings()
    ]);

    return {
      locations: locationsRes.status === 'fulfilled' ? (locationsRes.value.result.locations || []) : [],
      team: teamRes.status === 'fulfilled' ? (teamRes.value.result.teamMembers || []) : [],
      services: catalogRes.status === 'fulfilled' ? (catalogRes.value.result.objects || []) : [],
      customers: customersRes.status === 'fulfilled' ? (customersRes.value.result.customers || []) : [],
      bookings: bookingsRes.status === 'fulfilled' ? (bookingsRes.value.result.bookings || []) : [],
      merchantId,
      hydratedAt: new Date().toISOString(),
      errors: [
        locationsRes.status === 'rejected' ? locationsRes.reason : null,
        teamRes.status === 'rejected' ? teamRes.reason : null,
        catalogRes.status === 'rejected' ? catalogRes.reason : null,
        customersRes.status === 'rejected' ? customersRes.reason : null,
        bookingsRes.status === 'rejected' ? bookingsRes.reason : null
      ].filter(e => e !== null)
    };
  } catch (error) {
    console.error('Square hydration error:', error);
    return {
      locations: [],
      team: [],
      services: [],
      customers: [],
      bookings: [],
      merchantId,
      hydratedAt: new Date().toISOString(),
      errors: [error.message]
    };
  }
}

/* =========================
   VERIFIED BRAIN ENTRY (MANDATORY)
   ========================= */

async function PESKOI_VERIFIED_BRAIN(input, base44, user) {
  // Get active Square connection
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({
    status: 'active',
    created_by: user.email
  });

  if (connections.length === 0) {
    return {
      state: 'blocked',
      message: 'Square is not connected. System cannot operate without Square data.',
      proposedAction: { page: 'ConnectSquare', label: 'Connect Square' },
      requiresConfirmation: false,
      squareContext: null
    };
  }

  const connection = connections[0];
  
  // Initialize Square client
  const squareClient = createSquareClient(
    connection.access_token,
    connection.is_sandbox ? 'sandbox' : 'production'
  );

  // Hydrate Square context
  const squareContext = await hydrateSquareContext(squareClient, connection.merchant_id);

  // Verify minimum required data
  if (squareContext.locations.length === 0) {
    return {
      state: 'alert',
      message: 'Square is connected but no location data is accessible. Check Square permissions.',
      proposedAction: { page: 'SquareSetup', label: 'Review Setup' },
      requiresConfirmation: false,
      squareContext
    };
  }

  // Classify intent
  const intent = await classifyIntent(input.text || '', squareContext);

  // Route to agent with hydrated context
  const result = await routeAgent(intent, base44, user, squareContext);

  return {
    ...result,
    squareContext: {
      locationCount: squareContext.locations.length,
      teamCount: squareContext.team.length,
      serviceCount: squareContext.services.length,
      customerCount: squareContext.customers.length,
      bookingCount: squareContext.bookings.length,
      hydratedAt: squareContext.hydratedAt,
      hasErrors: squareContext.errors.length > 0
    }
  };
}

/* =========================
   INTENT CLASSIFICATION (Context-Aware)
   ========================= */

async function classifyIntent(text, squareContext) {
  const patterns = {
    status: /what'?s happening|status|anything broken|system|check|healthy|bookings/i,
    availability: /available|availability|when can|open slot|free time/i,
    booking: /book|appointment|schedule|reserve/i,
    customer: /client|customer|who is|find customer/i,
    team: /stylist|team member|who'?s working/i,
    services: /service|what do you offer|menu|price/i,
    inbox: /messages|inbox|conversations|chat|reply/i,
    diagnostics: /what'?s broken|diagnose|check system|issues|errors/i,
    help: /help|what can you do|commands/i
  };

  for (const [domain, pattern] of Object.entries(patterns)) {
    if (pattern.test(text)) {
      return { domain, text, squareContext };
    }
  }

  return { domain: 'unknown', text, squareContext };
}

/* =========================
   AGENT ROUTING (Context-Aware)
   ========================= */

async function routeAgent(intent, base44, user, squareContext) {
  switch (intent.domain) {
    case 'status':
      return await handleStatus(base44, user, squareContext);
    
    case 'availability':
      return await handleAvailability(squareContext);
    
    case 'booking':
      return await handleBooking(squareContext);
    
    case 'customer':
      return await handleCustomer(squareContext);
    
    case 'team':
      return await handleTeam(squareContext);
    
    case 'services':
      return await handleServices(squareContext);
    
    case 'inbox':
      return {
        state: 'ready',
        message: 'View your unified inbox for messages across all channels.',
        proposedAction: { page: 'Inbox', label: 'Open Inbox' },
        requiresConfirmation: false
      };
    
    case 'diagnostics':
      return await handleDiagnostics(base44, user, squareContext);
    
    case 'help':
      return {
        state: 'ready',
        message: 'I can check status, availability, bookings, customers, team, services, inbox, or diagnostics.',
        proposedAction: null,
        requiresConfirmation: false
      };
    
    default:
      return {
        state: 'ready',
        message: 'Command not recognized. Try: "Status", "Availability", "Bookings", "Customers", or "Help".',
        proposedAction: null,
        requiresConfirmation: false
      };
  }
}

/* =========================
   AGENT HANDLERS (Real Data Only)
   ========================= */

async function handleStatus(base44, user, squareContext) {
  const upcomingBookings = squareContext.bookings.filter(b => {
    const startTime = new Date(b.startAt);
    return startTime > new Date() && b.status !== 'CANCELLED';
  });

  if (upcomingBookings.length === 0) {
    return {
      state: 'ready',
      message: `Square connected. ${squareContext.customerCount} customers. No upcoming bookings.`,
      proposedAction: null,
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: `Square operational. ${upcomingBookings.length} upcoming bookings. ${squareContext.customerCount} customers.`,
    proposedAction: null,
    requiresConfirmation: false
  };
}

async function handleAvailability(squareContext) {
  const teamCount = squareContext.team.filter(t => t.status === 'ACTIVE').length;
  
  if (teamCount === 0) {
    return {
      state: 'alert',
      message: 'No active team members found in Square. Configure team to enable bookings.',
      proposedAction: { page: 'Settings', label: 'Configure Team' },
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: `${teamCount} active team members. Check Square for real-time availability.`,
    proposedAction: { page: 'Calendar', label: 'View Calendar' },
    requiresConfirmation: false
  };
}

async function handleBooking(squareContext) {
  const activeServices = squareContext.services.filter(s => !s.isDeleted);
  const activeTeam = squareContext.team.filter(t => t.status === 'ACTIVE');

  if (activeServices.length === 0) {
    return {
      state: 'alert',
      message: 'No services configured in Square. Add services to enable bookings.',
      proposedAction: { page: 'Settings', label: 'Configure Services' },
      requiresConfirmation: false
    };
  }

  if (activeTeam.length === 0) {
    return {
      state: 'alert',
      message: 'No active team members. Configure team in Square to enable bookings.',
      proposedAction: { page: 'Settings', label: 'Configure Team' },
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: `${activeServices.length} services, ${activeTeam.length} team members available for booking.`,
    proposedAction: { page: 'Book', label: 'Create Booking' },
    requiresConfirmation: false
  };
}

async function handleCustomer(squareContext) {
  return {
    state: 'ready',
    message: `${squareContext.customers.length} customers in Square database.`,
    proposedAction: { page: 'Clients', label: 'View Clients' },
    requiresConfirmation: false
  };
}

async function handleTeam(squareContext) {
  const activeTeam = squareContext.team.filter(t => t.status === 'ACTIVE');
  
  return {
    state: 'ready',
    message: `${activeTeam.length} active team members.`,
    proposedAction: { page: 'Settings', label: 'View Team' },
    requiresConfirmation: false
  };
}

async function handleServices(squareContext) {
  const activeServices = squareContext.services.filter(s => !s.isDeleted);
  
  return {
    state: 'ready',
    message: `${activeServices.length} services configured.`,
    proposedAction: { page: 'Settings', label: 'View Services' },
    requiresConfirmation: false
  };
}

async function handleDiagnostics(base44, user, squareContext) {
  const errors = await base44.asServiceRole.entities.ErrorLog.filter(
    { resolved: false },
    '-timestamp',
    5
  );

  const issues = [];
  
  if (squareContext.errors.length > 0) {
    issues.push('Square API errors detected');
  }
  
  if (squareContext.locations.length === 0) {
    issues.push('No locations accessible');
  }
  
  if (squareContext.team.length === 0) {
    issues.push('No team members configured');
  }
  
  if (squareContext.services.length === 0) {
    issues.push('No services configured');
  }
  
  if (errors.length > 0) {
    issues.push(`${errors.length} unresolved errors`);
  }

  if (issues.length > 0) {
    return {
      state: 'error',
      message: `Issues detected: ${issues.join(', ')}.`,
      proposedAction: { page: 'SystemStatus', label: 'View Details' },
      requiresConfirmation: false
    };
  }

  return {
    state: 'ready',
    message: 'All systems operational. No issues detected.',
    proposedAction: null,
    requiresConfirmation: false
  };
}

/* =========================
   DENO SERVER ENTRY POINT
   ========================= */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { source, text, payload } = await req.json();

    const result = await PESKOI_VERIFIED_BRAIN({ source, text, payload }, base44, user);

    return Response.json({
      ...result,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('PESKOI Verified Brain error:', error);
    return Response.json({
      state: 'error',
      message: 'Unable to process request.',
      proposedAction: null,
      requiresConfirmation: false,
      error: error.message
    }, { status: 500 });
  }
});