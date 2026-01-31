import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { getAdapter } from './adapters/adapterFactory.js';

/**
 * LOLA's Intuition Layer
 * Platform-agnostic — adapts to Square, Vagaro, Boulevard, etc.
 * Anticipates needs before they're explicitly stated
 * Proactive, seamless, never intrusive
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { context, action, data } = await req.json();

    // Detect connected platform
    const businesses = await base44.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ suggestions: [] });
    }
    
    const business = businesses[0];
    const platform = business.booking_platform || 'square';
    const adapter = getAdapter(platform, business);

    // Generate intuitive suggestions based on platform data
    const suggestions = await generateIntuition(base44, adapter, platform, context, action, data, user);

    return Response.json({ suggestions });

  } catch (error) {
    console.error('Intuition error:', error);
    return Response.json({ suggestions: [] }, { status: 200 });
  }
});

async function generateIntuition(base44, adapter, platform, context, action, data, user) {
  const suggestions = [];

  // After booking creation
  if (action === 'booking_created') {
    const booking = data.booking;
    
    // Check if client is new (platform-agnostic)
    const isNewClient = await checkIfNewClient(adapter, booking.client_email || booking.customer_email);
    
    if (isNewClient) {
      suggestions.push({
        message: "This looks like a new client. Want me to send them a welcome message with what to expect?",
        action: 'send_welcome',
        priority: 'high',
        data: { booking_id: booking.id, client_email: booking.client_email || booking.customer_email }
      });
    }

    // Suggest reminder setup
    suggestions.push({
      message: "I can send them a reminder 24 hours before. Should I set that up?",
      action: 'setup_reminder',
      priority: 'medium',
      data: { booking_id: booking.id, hours_before: 24 }
    });

    // Check if service typically has add-ons
    const services = booking.services || booking.service_names || [];
    const hasAddOns = checkServiceAddOns(services);
    if (hasAddOns) {
      suggestions.push({
        message: "I noticed this service pairs well with a treatment. Want me to suggest it to them?",
        action: 'suggest_addon',
        priority: 'low',
        data: { booking_id: booking.id }
      });
    }
  }

  // After service creation
  if (action === 'service_created') {
    const service = data.service;
    
    suggestions.push({
      message: "Want me to draft a description for this service? I can make it sound luxury.",
      action: 'draft_description',
      priority: 'high',
      data: { service_id: service.id }
    });

    // Check similar services for pricing guidance (platform-agnostic)
    const similarServices = await findSimilarServices(adapter, service.name);
    if (similarServices.length > 0) {
      const avgPrice = similarServices.reduce((sum, s) => sum + (s.price || 0), 0) / similarServices.length;
      suggestions.push({
        message: `Similar services are priced around $${avgPrice.toFixed(0)}. Does that sound right for you?`,
        action: 'review_pricing',
        priority: 'medium',
        data: { service_id: service.id, suggested_price: avgPrice }
      });
    }
  }

  // Pattern: Multiple bookings cancelled recently
  if (context === 'dashboard_view') {
    const recentCancellations = await getRecentCancellations(adapter);
    if (recentCancellations.length >= 3) {
      suggestions.push({
        message: "I noticed a few cancellations this week. Want me to reach out and see if they want to reschedule?",
        action: 'followup_cancellations',
        priority: 'medium',
        data: { cancellation_ids: recentCancellations.map(c => c.id) }
      });
    }

    // Pattern: Low upcoming bookings
    const upcomingCount = await getUpcomingBookingsCount(adapter);
    if (upcomingCount < 5) {
      suggestions.push({
        message: "Your calendar's pretty open. I can reach out to clients who are due for a visit. Should I?",
        action: 'retention_outreach',
        priority: 'high',
        data: {}
      });
    }

    // Pattern: Client hasn't left review after visit
    const completedNoReview = await getCompletedWithoutReview(base44);
    if (completedNoReview.length > 0) {
      const client = completedNoReview[0];
      suggestions.push({
        message: `${client.client_name} had a great visit but didn't leave a review. Want me to send a gentle ask?`,
        action: 'request_review',
        priority: 'low',
        data: { client_id: client.id }
      });
    }
  }

  // Pattern: After viewing client profile
  if (action === 'viewing_client' && data.client) {
    const client = data.client;
    const daysSinceVisit = await getDaysSinceLastVisit(adapter, client.id || client.customer_id);
    
    if (daysSinceVisit > 45) {
      suggestions.push({
        message: `It's been ${daysSinceVisit} days since their last visit. Should I send them a friendly check-in?`,
        action: 'client_checkin',
        priority: 'medium',
        data: { client_id: client.id || client.customer_id }
      });
    }

    // Check if they have preferences saved
    const hasPreferences = client.preferences && Object.keys(client.preferences).length > 0;
    if (!hasPreferences) {
      suggestions.push({
        message: "Want me to add a note section for this client's preferences? It helps personalize future visits.",
        action: 'setup_preferences',
        priority: 'low',
        data: { client_id: client.id || client.customer_id }
      });
    }
  }

  // Pattern: Setting up business hours
  if (action === 'editing_hours') {
    suggestions.push({
      message: "Once you save these hours, I can auto-block unavailable times in your calendar. Want that?",
      action: 'sync_availability',
      priority: 'high',
      data: {}
    });
  }

  // PROACTIVE CLIENT MESSAGING (contextual only, never spam)
  if (context === 'proactive_check') {
    const proactiveMessages = await generateProactiveMessages(adapter, base44);
    suggestions.push(...proactiveMessages);
  }

  // Return max 2 suggestions, prioritized
  return suggestions
    .sort((a, b) => {
      const priority = { high: 3, medium: 2, low: 1 };
      return priority[b.priority] - priority[a.priority];
    })
    .slice(0, 2);
}

/**
 * Generate proactive client messages
 * Rules: Context-driven, value-based, max 1-2 per client per visit cycle
 */
async function generateProactiveMessages(adapter, base44) {
  const messages = [];

  try {
    // Get all clients with recent completed appointments
    const completedBookings = await adapter.getBookings();
    const recentCompleted = completedBookings
      .filter(b => {
        const isCompleted = (b.status || '').toLowerCase() === 'completed';
        const completedDate = new Date(b.updated_at || b.appointment_date);
        const daysSince = (Date.now() - completedDate.getTime()) / (1000 * 60 * 60 * 24);
        return isCompleted && daysSince >= 7 && daysSince <= 14;
      })
      .slice(0, 5); // Limit to 5 clients max

    for (const booking of recentCompleted) {
      const clientId = booking.customer_id || booking.client_id;
      const services = booking.services || booking.service_names || [];
      
      // Check if already contacted recently
      const recentOutreach = await checkRecentOutreach(base44, clientId);
      if (recentOutreach) continue;

      // 1. Follow-up service suggestion (contextual)
      const followUpService = detectFollowUpService(services);
      if (followUpService) {
        messages.push({
          message: `${booking.customer_name || 'Client'} had ${services[0]} last week. Should I suggest ${followUpService} as a follow-up?`,
          action: 'send_followup_suggestion',
          priority: 'medium',
          data: {
            client_id: clientId,
            client_name: booking.customer_name || booking.client_name,
            client_contact: booking.customer_email || booking.customer_phone,
            suggested_service: followUpService,
            previous_service: services[0]
          }
        });
      }

      // 2. Loyalty milestone (only after X visits)
      const visitCount = await getClientVisitCount(adapter, clientId);
      if (visitCount > 0 && visitCount % 5 === 0) {
        messages.push({
          message: `${booking.customer_name || 'Client'} just hit ${visitCount} visits. Want me to send a thank you message?`,
          action: 'send_loyalty_thanks',
          priority: 'low',
          data: {
            client_id: clientId,
            client_name: booking.customer_name || booking.client_name,
            client_contact: booking.customer_email || booking.customer_phone,
            visit_count: visitCount
          }
        });
      }
    }

    // 3. Seasonal service reminders (time-based + service-based)
    const seasonalOpportunities = await detectSeasonalOpportunities(adapter);
    messages.push(...seasonalOpportunities);

  } catch (error) {
    console.error('Proactive messaging error:', error);
  }

  return messages.slice(0, 3); // Max 3 proactive suggestions
}

/**
 * Detect logical follow-up services based on what was done
 */
function detectFollowUpService(services) {
  const serviceStr = services.join(' ').toLowerCase();
  
  // Color → Toner/Gloss
  if (serviceStr.includes('color') || serviceStr.includes('highlight')) {
    return 'toner refresh';
  }
  
  // Keratin → Trim
  if (serviceStr.includes('keratin') || serviceStr.includes('treatment')) {
    return 'trim';
  }
  
  // Haircut → Styling
  if (serviceStr.includes('cut') || serviceStr.includes('trim')) {
    return 'blowout';
  }
  
  return null;
}

/**
 * Check if client was contacted in last 14 days (prevent spam)
 */
async function checkRecentOutreach(base44, clientId) {
  try {
    const twoWeeksAgo = new Date();
    twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);
    
    const recentOutreach = await base44.entities.OutreachAttempt.filter({
      client_id: clientId
    }, '-created_date', 5);
    
    return recentOutreach.some(o => new Date(o.created_date) > twoWeeksAgo);
  } catch {
    return false;
  }
}

/**
 * Get total visit count for loyalty tracking
 */
async function getClientVisitCount(adapter, clientId) {
  try {
    const allBookings = await adapter.getBookings();
    return allBookings.filter(b => 
      (b.customer_id || b.client_id) === clientId &&
      (b.status || '').toLowerCase() === 'completed'
    ).length;
  } catch {
    return 0;
  }
}

/**
 * Detect seasonal service opportunities
 * Example: Summer highlights, winter treatments
 */
async function detectSeasonalOpportunities(adapter) {
  const opportunities = [];
  const currentMonth = new Date().getMonth() + 1; // 1-12
  
  try {
    const clients = await adapter.getCustomers();
    const bookings = await adapter.getBookings();
    
    // Spring/Summer (April-August): Highlight season
    if (currentMonth >= 4 && currentMonth <= 8) {
      const colorClients = findClientsWithService(clients, bookings, ['color', 'highlight']);
      const needsHighlights = colorClients.filter(c => {
        const lastVisit = getLastVisitDate(bookings, c.id);
        const daysSince = (Date.now() - lastVisit.getTime()) / (1000 * 60 * 60 * 24);
        return daysSince > 60; // 2+ months
      }).slice(0, 2);
      
      if (needsHighlights.length > 0) {
        opportunities.push({
          message: `${needsHighlights.length} clients haven't had highlights in 2+ months. Summer refresh outreach?`,
          action: 'seasonal_highlight_reminder',
          priority: 'low',
          data: { clients: needsHighlights, season: 'summer' }
        });
      }
    }
    
    // Fall/Winter (September-February): Treatment season
    if (currentMonth >= 9 || currentMonth <= 2) {
      const treatmentClients = findClientsWithService(clients, bookings, ['treatment', 'keratin']);
      const needsTreatment = treatmentClients.filter(c => {
        const lastVisit = getLastVisitDate(bookings, c.id);
        const daysSince = (Date.now() - lastVisit.getTime()) / (1000 * 60 * 60 * 24);
        return daysSince > 90; // 3+ months
      }).slice(0, 2);
      
      if (needsTreatment.length > 0) {
        opportunities.push({
          message: `${needsTreatment.length} clients are due for winter treatment. Want me to reach out?`,
          action: 'seasonal_treatment_reminder',
          priority: 'low',
          data: { clients: needsTreatment, season: 'winter' }
        });
      }
    }
  } catch (error) {
    console.error('Seasonal detection error:', error);
  }
  
  return opportunities;
}

/**
 * Find clients who have received specific services
 */
function findClientsWithService(clients, bookings, serviceKeywords) {
  const clientIds = new Set();
  
  bookings.forEach(b => {
    const services = (b.services || b.service_names || []).join(' ').toLowerCase();
    if (serviceKeywords.some(kw => services.includes(kw))) {
      clientIds.add(b.customer_id || b.client_id);
    }
  });
  
  return clients.filter(c => clientIds.has(c.id)).slice(0, 10);
}

/**
 * Get last visit date for a client
 */
function getLastVisitDate(bookings, clientId) {
  const clientBookings = bookings
    .filter(b => (b.customer_id || b.client_id) === clientId)
    .sort((a, b) => {
      const dateA = new Date(a.start_at || a.appointment_date || 0);
      const dateB = new Date(b.start_at || b.appointment_date || 0);
      return dateB - dateA;
    });
  
  if (clientBookings.length === 0) return new Date(0);
  return new Date(clientBookings[0].start_at || clientBookings[0].appointment_date);
}

// Helper: Check if client is new (platform-agnostic)
async function checkIfNewClient(adapter, email) {
  if (!email) return false;
  try {
    const bookings = await adapter.getBookings();
    const clientBookings = bookings.filter(b => 
      (b.customer_email || b.client_email) === email
    );
    return clientBookings.length <= 1;
  } catch {
    return false;
  }
}

// Helper: Check if service has common add-ons
function checkServiceAddOns(services) {
  const addOnKeywords = ['color', 'highlight', 'treatment', 'gloss', 'toner'];
  return services.some(s => addOnKeywords.some(kw => s.toLowerCase().includes(kw)));
}

// Helper: Find similar services (platform-agnostic)
async function findSimilarServices(adapter, serviceName) {
  try {
    const allServices = await adapter.getServices();
    
    // Simple similarity check
    const keywords = serviceName.toLowerCase().split(' ');
    return allServices.filter(s => 
      keywords.some(kw => (s.name || s.service_name || '').toLowerCase().includes(kw))
    ).slice(0, 3);
  } catch {
    return [];
  }
}

// Helper: Get recent cancellations (platform-agnostic)
async function getRecentCancellations(adapter) {
  try {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    
    const bookings = await adapter.getBookings();
    return bookings.filter(apt => {
      const isCancelled = (apt.status || '').toLowerCase().includes('cancel');
      const isRecent = new Date(apt.updated_at || apt.updated_date) > sevenDaysAgo;
      return isCancelled && isRecent;
    });
  } catch {
    return [];
  }
}

// Helper: Get upcoming bookings count (platform-agnostic)
async function getUpcomingBookingsCount(adapter) {
  try {
    const today = new Date().toISOString().split('T')[0];
    const bookings = await adapter.getBookings();
    return bookings.filter(apt => {
      const appointmentDate = apt.start_at || apt.appointment_date || '';
      const isFuture = appointmentDate >= today;
      const notCancelled = !(apt.status || '').toLowerCase().includes('cancel');
      return isFuture && notCancelled;
    }).length;
  } catch {
    return 0;
  }
}

// Helper: Get completed without review
async function getCompletedWithoutReview(base base44) {
  try {
    const recentCompleted = await base44.entities.Appointment.filter({ status: 'completed' }, '-updated_date', 10);
    const reviewRequests = await base44.entities.ReviewRequest.list('-created_date', 50);
    
    return recentCompleted.filter(apt => {
      const hasReviewRequest = reviewRequests.some(rr => rr.appointment_id === apt.id);
      return !hasReviewRequest;
    }).slice(0, 3);
  } catch {
    return [];
  }
}

// Helper: Days since last visit (platform-agnostic)
async function getDaysSinceLastVisit(adapter, clientId) {
  try {
    const bookings = await adapter.getBookings();
    const clientBookings = bookings
      .filter(b => (b.customer_id || b.client_id) === clientId)
      .sort((a, b) => {
        const dateA = new Date(a.start_at || a.appointment_date || 0);
        const dateB = new Date(b.start_at || b.appointment_date || 0);
        return dateB - dateA;
      });
    
    if (clientBookings.length === 0) return 999;
    
    const lastVisit = new Date(clientBookings[0].start_at || clientBookings[0].appointment_date);
    const today = new Date();
    return Math.floor((today - lastVisit) / (1000 * 60 * 60 * 24));
  } catch {
    return 0;
  }
}