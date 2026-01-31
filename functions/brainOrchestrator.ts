import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Permission guard - what Brain can and cannot do
function hasPermission(eventType) {
  const forbidden = [
    'PAYMENT_CHANGE',
    'PRICE_UPDATE',
    'CREDENTIAL_MODIFY',
    'BILLING_CHANGE',
    'AUTO_EXECUTE_CAMPAIGN', // Never auto-execute marketing
    'AUTO_SEND_BLAST' // Never spam
  ];
  return !forbidden.includes(eventType);
}

// Route events to appropriate insights
async function routeEvent(event, base44, user) {
  if (!hasPermission(event.type)) {
    return null;
  }

  switch (event.type) {
    case 'SQUARE_DISCONNECTED':
      return {
        level: 'error',
        message: 'Square is not connected. This blocks bookings and availability.',
        action: {
          label: 'Connect Square',
          page: 'ConnectSquare'
        }
      };

    case 'WEBHOOK_MISSING':
      return {
        level: 'warning',
        message: 'Real-time webhooks are not enabled. Changes in Square may not sync instantly.',
        action: {
          label: 'Fix now',
          page: 'SquareSync'
        }
      };

    case 'NO_APPOINTMENTS':
      return {
        level: 'warning',
        message: 'No appointments scheduled for today.',
        action: {
          label: 'Review',
          page: 'Calendar'
        }
      };

    case 'SYSTEM_ERROR':
      const errorCount = event.payload?.errorCount || 1;
      return {
        level: 'error',
        message: `${errorCount} unresolved system error(s) detected.`,
        action: {
          label: 'Review',
          page: 'SystemStatus'
        }
      };

    case 'BOOKING_FAILURE':
      return {
        level: 'error',
        message: 'Recent booking attempt failed. Square integration may need attention.',
        action: {
          label: 'Check Connection',
          page: 'SquareSync'
        }
      };

    case 'OAUTH_EXPIRED':
      return {
        level: 'error',
        message: 'Square authorization expired. Reconnect to restore booking sync.',
        action: {
          label: 'Reconnect',
          page: 'ConnectSquare'
        }
      };

    case 'AUTHORIZATION_EXPIRED':
      return {
        level: 'error',
        message: 'Square authorization expired. Reconnect to restore sync.',
        action: {
          label: 'Reconnect Square',
          page: 'ConnectSquare'
        }
      };

    case 'SCHEDULE_CONFLICT':
      return {
        level: 'warning',
        message: `${event.payload?.conflictCount || 'Multiple'} scheduling conflicts detected. Consider adjusting availability.`,
        action: {
          label: 'Review Calendar',
          page: 'Calendar'
        }
      };

    case 'LOW_INVENTORY':
      return {
        level: 'info',
        message: `${event.payload?.productCount || 'Some'} products running low based on recent usage.`,
        action: {
          label: 'Review Inventory',
          page: 'Products'
        }
      };

    case 'NEGATIVE_FEEDBACK':
      return {
        level: 'warning',
        message: `Recent negative review detected — ${event.payload?.rating}★. Consider follow-up.`,
        action: {
          label: 'View Reviews',
          page: 'ReputationManager'
        }
      };

    case 'SERVICE_IMPROVEMENT':
      return {
        level: 'info',
        message: `Feedback suggests improvement opportunity for ${event.payload?.service || 'a service'}.`,
        action: {
          label: 'Analyze',
          page: 'ServiceIntelligence'
        }
      };

    case 'MARKETING_OPPORTUNITY':
      return {
        level: 'info',
        message: `${event.payload?.clientCount || 'Multiple'} clients eligible for re-engagement based on visit patterns.`,
        action: {
          label: 'Review Opportunities',
          page: 'ProactiveOutreach'
        }
      };

    case 'BOOKING_TREND_SHIFT':
      return {
        level: 'info',
        message: `Booking volume ${event.payload?.trend || 'changed'} compared to previous period.`,
        action: {
          label: 'View Analytics',
          page: 'Analytics'
        }
      };

    default:
      return null;
  }
}

// Detect events from system state
async function detectEvents(base44, user) {
  const events = [];

  // Check Square connection
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    status: 'active',
    created_by: user.email 
  });

  if (connections.length === 0) {
    events.push({
      type: 'SQUARE_DISCONNECTED',
      source: 'system',
      timestamp: new Date().toISOString()
    });
    return events; // Block further checks
  }

  const connection = connections[0];

  // Check for upcoming appointments
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const appointments = await base44.asServiceRole.entities.Appointment.filter(
    { merchant_id: connection.merchant_id },
    '-appointment_date',
    20
  );

  const upcomingAppointments = appointments.filter(apt => {
    const aptDate = new Date(apt.appointment_date);
    return aptDate >= today;
  });

  if (upcomingAppointments.length === 0) {
    events.push({
      type: 'NO_APPOINTMENTS',
      source: 'calendar',
      timestamp: new Date().toISOString()
    });
  }

  // Check webhook status
  try {
    const syncStatusRes = await base44.functions.invoke('squareSyncStatus', {});
    const syncStatus = syncStatusRes.data;

    if (syncStatus.connected && !syncStatus.webhook?.configured) {
      events.push({
        type: 'WEBHOOK_MISSING',
        source: 'square',
        timestamp: new Date().toISOString()
      });
    }
  } catch (err) {
    // Webhook check failed, skip
  }

  // Check for unresolved errors
  const errors = await base44.asServiceRole.entities.ErrorLog.filter(
    { resolved: false },
    '-timestamp',
    10
  );

  if (errors.length > 0) {
    // Check for specific event types
    const bookingFailures = errors.filter(e => e.code === 'BOOKING_FAILURE');
    const oauthExpired = errors.filter(e => e.code === 'OAUTH_EXPIRED');

    if (bookingFailures.length > 0) {
      events.push({
        type: 'BOOKING_FAILURE',
        source: 'system',
        timestamp: new Date().toISOString(),
        payload: { count: bookingFailures.length }
      });
    }

    if (oauthExpired.length > 0) {
      events.push({
        type: 'OAUTH_EXPIRED',
        source: 'system',
        timestamp: new Date().toISOString()
      });
    }

    if (errors.length > (bookingFailures.length + oauthExpired.length)) {
      events.push({
        type: 'SYSTEM_ERROR',
        source: 'system',
        timestamp: new Date().toISOString(),
        payload: { errorCount: errors.length }
      });
    }
  }

  // AGENT 1: Detect operational bottlenecks
  const operationalEvents = await detectOperationalBottlenecks(base44, connection.merchant_id);
  events.push(...operationalEvents);

  // AGENT 2: Analyze feedback patterns
  const feedbackEvents = await detectFeedbackPatterns(base44, connection.merchant_id);
  events.push(...feedbackEvents);

  // AGENT 3: Identify marketing opportunities
  const marketingEvents = await detectMarketingOpportunities(base44, connection.merchant_id);
  events.push(...marketingEvents);

  return events;
}

// AGENT 1: Operational Intelligence
async function detectOperationalBottlenecks(base44, merchantId) {
  const events = [];

  try {
    // Check for scheduling conflicts (double-bookings, overlaps)
    const recentAppointments = await base44.asServiceRole.entities.Appointment.filter(
      { merchant_id: merchantId },
      '-appointment_date',
      50
    );

    const conflicts = detectSchedulingConflicts(recentAppointments);
    if (conflicts > 0) {
      events.push({
        type: 'SCHEDULE_CONFLICT',
        source: 'operations',
        timestamp: new Date().toISOString(),
        payload: { conflictCount: conflicts }
      });
    }

    // Check inventory levels (products running low)
    const inventoryInsights = await base44.asServiceRole.entities.InventoryInsight.filter(
      { status: 'low' },
      '-analysis_date',
      5
    );

    if (inventoryInsights.length > 0) {
      events.push({
        type: 'LOW_INVENTORY',
        source: 'operations',
        timestamp: new Date().toISOString(),
        payload: { productCount: inventoryInsights.length }
      });
    }
  } catch (err) {
    // Silent fail
  }

  return events;
}

// AGENT 2: Feedback Intelligence
async function detectFeedbackPatterns(base44, merchantId) {
  const events = [];

  try {
    // Check for recent negative reviews
    const recentReviews = await base44.asServiceRole.entities.ReputationEvent.filter(
      { sentiment: 'negative' },
      '-created_date',
      5
    );

    if (recentReviews.length > 0) {
      const latestReview = recentReviews[0];
      events.push({
        type: 'NEGATIVE_FEEDBACK',
        source: 'reputation',
        timestamp: new Date().toISOString(),
        payload: { rating: latestReview.rating }
      });
    }

    // Analyze service feedback patterns (requires aggregation)
    const allReviews = await base44.asServiceRole.entities.ReputationEvent.list('-created_date', 30);
    const serviceIssues = analyzeServicePatterns(allReviews);
    
    if (serviceIssues.service) {
      events.push({
        type: 'SERVICE_IMPROVEMENT',
        source: 'reputation',
        timestamp: new Date().toISOString(),
        payload: { service: serviceIssues.service }
      });
    }
  } catch (err) {
    // Silent fail
  }

  return events;
}

// AGENT 3: Marketing Intelligence
async function detectMarketingOpportunities(base44, merchantId) {
  const events = [];

  try {
    // Find clients at risk (no visit in 60+ days)
    const atRiskClients = await base44.asServiceRole.entities.ClientRetentionAnalysis.filter(
      { risk_level: 'high' },
      '-last_visit',
      10
    );

    if (atRiskClients.length >= 3) {
      events.push({
        type: 'MARKETING_OPPORTUNITY',
        source: 'marketing',
        timestamp: new Date().toISOString(),
        payload: { clientCount: atRiskClients.length }
      });
    }

    // Detect booking trend shifts
    const recentBookings = await base44.asServiceRole.entities.Appointment.filter(
      { merchant_id: merchantId },
      '-created_date',
      100
    );

    const trendShift = detectBookingTrendShift(recentBookings);
    if (trendShift) {
      events.push({
        type: 'BOOKING_TREND_SHIFT',
        source: 'analytics',
        timestamp: new Date().toISOString(),
        payload: { trend: trendShift }
      });
    }
  } catch (err) {
    // Silent fail
  }

  return events;
}

// Helper: Detect scheduling conflicts
function detectSchedulingConflicts(appointments) {
  let conflicts = 0;
  const appointmentsByDate = {};

  for (const apt of appointments) {
    const key = `${apt.appointment_date}_${apt.appointment_time}_${apt.stylist}`;
    if (appointmentsByDate[key]) {
      conflicts++;
    } else {
      appointmentsByDate[key] = true;
    }
  }

  return conflicts;
}

// Helper: Analyze service feedback patterns
function analyzeServicePatterns(reviews) {
  const serviceComplaints = {};
  
  for (const review of reviews) {
    if (review.sentiment === 'negative' && review.context?.service) {
      const service = review.context.service;
      serviceComplaints[service] = (serviceComplaints[service] || 0) + 1;
    }
  }

  const sortedServices = Object.entries(serviceComplaints)
    .sort((a, b) => b[1] - a[1]);

  return sortedServices.length > 0 && sortedServices[0][1] >= 2
    ? { service: sortedServices[0][0] }
    : {};
}

// Helper: Detect booking trend shifts
function detectBookingTrendShift(bookings) {
  if (bookings.length < 20) return null;

  const now = new Date();
  const last7Days = bookings.filter(b => {
    const diff = now - new Date(b.created_date);
    return diff <= 7 * 24 * 60 * 60 * 1000;
  }).length;

  const previous7Days = bookings.filter(b => {
    const diff = now - new Date(b.created_date);
    return diff > 7 * 24 * 60 * 60 * 1000 && diff <= 14 * 24 * 60 * 60 * 1000;
  }).length;

  if (previous7Days === 0) return null;

  const change = ((last7Days - previous7Days) / previous7Days) * 100;

  if (change >= 20) return 'increasing';
  if (change <= -20) return 'decreasing';

  return null;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Detect current system events
    const events = await detectEvents(base44, user);

    // Route events to insights
    const insights = [];
    for (const event of events) {
      const insight = await routeEvent(event, base44, user);
      if (insight) {
        insights.push(insight);
      }
    }

    return Response.json({ 
      insights,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Brain orchestrator error:', error);
    return Response.json({
      insights: [],
      error: error.message
    }, { status: 500 });
  }
});