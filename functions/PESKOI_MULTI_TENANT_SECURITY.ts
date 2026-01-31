// PESKOI — Multi-Tenant Security Layer
// Ensures strict tenant isolation for all Square operations using Base44 RLS

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Client as SquareClient } from 'npm:square@39.1.0';

/* =========================
   TENANT CONTEXT (Base44 User = Tenant)
   ========================= */

export async function loadTenantContext(base44, user) {
  if (!user || !user.email) {
    throw new Error('TENANT_NOT_AUTHENTICATED');
  }

  // Base44 RLS automatically filters by created_by = user.email
  const connections = await base44.entities.SquareConnection.filter({
    status: 'active'
  });

  if (connections.length === 0) {
    throw new Error('TENANT_NOT_CONNECTED');
  }

  // Multiple connections not supported yet - use first active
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
   SECURE SQUARE CLIENT (Per-Tenant)
   ========================= */

export function createTenantSquareClient(tenantContext) {
  return new SquareClient({
    accessToken: tenantContext.accessToken,
    environment: tenantContext.isSandbox ? 'sandbox' : 'production'
  });
}

/* =========================
   HARD ISOLATION GUARD
   ========================= */

export function assertTenantIsolation(tenantContext, requestedMerchantId) {
  if (requestedMerchantId && tenantContext.merchantId !== requestedMerchantId) {
    throw new Error('TENANT_DATA_ISOLATION_VIOLATION');
  }
}

/* =========================
   VERIFIED DATA HYDRATION (Tenant-Scoped)
   ========================= */

export async function hydrateTenantSquareData(tenantContext) {
  const square = createTenantSquareClient(tenantContext);

  try {
    const [locationsRes, teamRes, catalogRes, customersRes, bookingsRes] = await Promise.allSettled([
      square.locationsApi.listLocations(),
      square.teamApi.searchTeamMembers({ query: {} }),
      square.catalogApi.listCatalog(undefined, 'ITEM'),
      square.customersApi.listCustomers(),
      square.bookingsApi.listBookings()
    ]);

    const locations = locationsRes.status === 'fulfilled' ? (locationsRes.value.result.locations || []) : [];
    const team = teamRes.status === 'fulfilled' ? (teamRes.value.result.teamMembers || []) : [];
    const services = catalogRes.status === 'fulfilled' ? (catalogRes.value.result.objects || []) : [];
    const customers = customersRes.status === 'fulfilled' ? (customersRes.value.result.customers || []) : [];
    const bookings = bookingsRes.status === 'fulfilled' ? (bookingsRes.value.result.bookings || []) : [];

    // Verify merchant isolation
    if (locations.length > 0) {
      assertTenantIsolation(tenantContext, locations[0].merchantId);
    }

    return {
      tenantId: tenantContext.tenantId,
      merchantId: tenantContext.merchantId,
      locationId: tenantContext.locationId,
      locations,
      team,
      services,
      customers,
      bookings,
      hydratedAt: new Date().toISOString(),
      errors: [
        locationsRes.status === 'rejected' ? locationsRes.reason?.message : null,
        teamRes.status === 'rejected' ? teamRes.reason?.message : null,
        catalogRes.status === 'rejected' ? catalogRes.reason?.message : null,
        customersRes.status === 'rejected' ? customersRes.reason?.message : null,
        bookingsRes.status === 'rejected' ? bookingsRes.reason?.message : null
      ].filter(e => e !== null)
    };
  } catch (error) {
    console.error('Square hydration error:', error);
    throw error;
  }
}

/* =========================
   TENANT-SAFE BRAIN ENTRY
   ========================= */

export async function PESKOI_TENANT_BRAIN(input, base44, user) {
  // Load tenant context with RLS protection
  const tenantContext = await loadTenantContext(base44, user);

  // Hydrate Square data for this tenant only
  const squareContext = await hydrateTenantSquareData(tenantContext);

  // Verify minimum data requirements
  if (squareContext.locations.length === 0) {
    return {
      state: 'alert',
      message: 'Square connected but no location data accessible. Check permissions.',
      proposedAction: { page: 'SquareSetup', label: 'Review Setup' },
      requiresConfirmation: false,
      squareContext: null
    };
  }

  // Route to domain handlers
  const result = await routeToHandler(input, base44, user, squareContext);

  return {
    ...result,
    tenantId: tenantContext.tenantId,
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
   INTELLIGENT ROUTING (Import)
   ========================= */

// Import intelligent router
const routeRequest = async (input, base44, user, squareContext) => {
  const routerRes = await fetch(Deno.env.get('BASE44_FUNCTION_URL') + '/PESKOI_INTELLIGENT_ROUTER', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input, squareContext })
  });
  return routerRes.json();
};

async function routeToHandler(input, base44, user, squareContext) {
  // Use intelligent router for context-aware routing
  try {
    return await routeRequest(input, base44, user, squareContext);
  } catch (error) {
    console.error('Router error, falling back:', error);
    // Fallback to simple routing
    return {
      state: 'ready',
      message: 'Router unavailable. Try: "Status", "Conversations", or "System Health".',
      proposedAction: null,
      requiresConfirmation: false
    };
  }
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

    const { source, text, payload } = await req.json();

    const result = await PESKOI_TENANT_BRAIN(
      { source, text, payload },
      base44,
      user
    );

    return Response.json({
      ...result,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('PESKOI Tenant Brain error:', error);
    
    if (error.message === 'TENANT_NOT_CONNECTED') {
      return Response.json({
        state: 'blocked',
        message: 'Square not connected. Connect to continue.',
        proposedAction: { page: 'ConnectSquare', label: 'Connect' },
        requiresConfirmation: false
      });
    }

    if (error.message === 'TENANT_DATA_ISOLATION_VIOLATION') {
      return Response.json({
        state: 'error',
        message: 'Security violation detected.',
        proposedAction: null,
        requiresConfirmation: false
      }, { status: 403 });
    }

    return Response.json({
      state: 'error',
      message: 'Unable to process request.',
      proposedAction: null,
      requiresConfirmation: false,
      error: error.message
    }, { status: 500 });
  }
});