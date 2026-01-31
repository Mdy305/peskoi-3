// PESKOI Brain 2.0 — Super Brain
// Unified orchestration: tenant isolation → Square hydration → Memory → LLM Reasoning → Execution

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Client as SquareClient } from 'npm:square@39.1.0';
import { textToSpeech } from './lolaUtils/voice.ts';
import { analyzeHairPhoto } from './lolaUtils/photoAnalysis.ts';
import { sendFollowUpEmail } from './lolaUtils/campaigns.ts';

/* =========================
   TENANT CONTEXT LOADER
   ========================= */

async function loadTenantContext(base44, user) {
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

async function hydrateSquareData(tenantContext) {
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
   SUPER BRAIN REASONING
   ========================= */

async function reasoningEngine(input, context, base44) {
  const prompt = `You are LOLA, the Super Brain AI for PESKOI salons.
  
  CONTEXT:
  - Tenant: ${context.tenant.tenantId}
  - Client: ${context.client.name} (VIP: ${context.client.vipStatus})
  - Memory: ${JSON.stringify(context.memory)}
  - Square Data: ${context.square.bookings.length} bookings, ${context.square.services.length} services.
  - User Input: "${input.text}"
  - Photo Analysis: ${input.photoAnalysis ? JSON.stringify(input.photoAnalysis) : 'None'}

  GOAL:
  Determine the best course of action. You can speak, execute actions (book, lookup), and update memory.

  AVAILABLE ACTIONS:
  - 'book_appointment': { service, date, time }
  - 'check_availability': { service, date }
  - 'send_email': { campaign_type }
  - 'handoff_to_human': { reason }
  - 'none': Just reply.

  OUTPUT JSON:
  {
    "speech": "Your response to the user",
    "action": "action_name" | null,
    "action_payload": {},
    "memory_update": { "preference": "key", "value": "value" } | null,
    "ui": { "surface": "cloud|calendar|inbox", "animation": "idle|processing|success" }
  }`;

  const result = await base44.integrations.Core.InvokeLLM({
    prompt,
    response_json_schema: {
      type: "object",
      properties: {
        speech: { type: "string" },
        action: { type: "string" },
        action_payload: { type: "object" },
        memory_update: { type: "object" },
        ui: { type: "object" }
      }
    }
  });

  return result;
}

/* =========================
   BRAIN ORCHESTRATOR
   ========================= */

async function PESKOI_BRAIN(input, base44, user) {
  // 1. Context
  const tenantContext = await loadTenantContext(base44, user);
  const squareContext = await hydrateSquareData(tenantContext);

  // 2. Memory Recall
  const client_id = input.payload?.client_id || input.payload?.user_id || user.id;
  const memoryRes = await base44.functions.invoke('lolaMemory', {
    action: 'recall',
    client_id: client_id
  });
  const memory = memoryRes.data?.memory || {};

  // 3. Photo Analysis (if applicable)
  let photoAnalysisResult = null;
  if (input.payload?.photo_url) {
    photoAnalysisResult = await analyzeHairPhoto(base44, input.payload.photo_url, input.text);
  }

  // 4. Reasoning
  const brainOutput = await reasoningEngine(
    { ...input, photoAnalysis: photoAnalysisResult },
    { tenant: tenantContext, square: squareContext, client: { name: 'Guest', vipStatus: false }, memory },
    base44
  );

  // 5. Execution
  if (brainOutput.action === 'book_appointment') {
    // Call booking logic (mocked for now or reuse previous logic)
    // For simplicity, we assume successful execution or handoff
  }

  if (brainOutput.memory_update) {
    await base44.functions.invoke('lolaMemory', {
      action: 'update_preference',
      client_id: client_id,
      data: { [brainOutput.memory_update.preference]: brainOutput.memory_update.value }
    });
  }

  if (brainOutput.action === 'send_email') {
    await sendFollowUpEmail(base44, client_id, brainOutput.action_payload?.campaign_type || 'follow_up_browsing');
  }

  // 6. Voice Synthesis (if voice mode)
  // If input.payload.voice_mode is true, we generate audio URL
  if (input.payload?.voice_mode) {
    const tts = await textToSpeech(brainOutput.speech);
    if (tts) {
      brainOutput.audio_url = tts.audioUrl;
    }
  }

  // 7. Return to Wrapper
  return {
    message: brainOutput.speech,
    ui: brainOutput.ui,
    proposedAction: brainOutput.action !== 'none' ? { type: brainOutput.action, payload: brainOutput.action_payload } : null,
    requiresConfirmation: brainOutput.action === 'book_appointment', // Require confirm for bookings
    audio_url: brainOutput.audio_url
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

    const { source, text, payload } = await req.json();

    const result = await PESKOI_BRAIN(
      { source, text, payload },
      base44,
      user
    );

    return Response.json(result);

  } catch (error) {
    console.error('PESKOI Brain error:', error);

    return Response.json({
      message: 'My brain is having a moment. Please try again.',
      ui: { surface: 'cloud', animation: 'alert' },
      error: error.message
    }, { status: 500 });
  }
});