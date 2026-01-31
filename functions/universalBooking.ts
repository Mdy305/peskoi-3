import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { createBookingAdapter } from './adapters/adapterFactory.js';
import { decide } from './orchestrator/decide.js';
import { formatLolaResponse } from './orchestrator/lolaPersonality.js';

/**
 * Universal Booking Endpoint with LOLA orchestration
 * Works with any platform (Square, Fresha, Vagaro, Mindbody, Booker, Calendly, Wix)
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user || !user.square_merchant_id) {
      return Response.json({ 
        agent: 'lola',
        status: 'blocked',
        message: 'Heyyy 💕 you need to connect your booking system first!'
      }, { status: 401 });
    }

    const { action, provider, service, customer, time, context, ...params } = await req.json();

    // Get business to determine platform
    const businesses = await base44.asServiceRole.entities.Business.filter({
      merchant_id: user.square_merchant_id
    });
    const business = businesses[0];
    const activePlatform = provider || business?.booking_platform || 'square';

    // Load stylist data dynamically (for LOLA's smart responses)
    let stylistData = null;
    if (params.staffId) {
      const adapter = await createBookingAdapter(base44, user.square_merchant_id);
      const staff = await adapter.getStaff();
      stylistData = staff.find(s => s.id === params.staffId);
    }

    // 1️⃣ LOLA decides if action should proceed
    const decision = await decide({
      provider: activePlatform,
      action,
      service,
      customer,
      time,
      context,
      stylistData
    });

    if (decision.blocked) {
      return Response.json({
        agent: 'lola',
        status: 'blocked',
        reason: decision.reason,
        message: decision.message,
        escalate: decision.escalate
      });
    }

    // 2️⃣ Create adapter for user's platform
    const adapter = await createBookingAdapter(base44, user.square_merchant_id);

    let result;

    switch (action) {
      case 'availability':
      case 'getAvailability':
        result = await adapter.getAvailability(
          decision.service?.id || params.serviceId,
          decision.time || params.date,
          params.staffId
        );
        break;

      case 'create':
      case 'createBooking':
        // Double-check LIVE availability before booking
        const liveAvailability = await adapter.getAvailability(
          decision.service.id,
          decision.time
        );
        
        if (!liveAvailability || liveAvailability.length === 0) {
          return Response.json({
            agent: 'lola',
            status: 'blocked',
            reason: 'no_availability',
            message: "Ugh that time just got taken! Let me find you something else real quick.",
            suggestedTimes: liveAvailability
          });
        }

        result = await adapter.createBooking({
          customerId: decision.customer.id,
          serviceId: decision.service.id,
          staffId: params.staffId,
          startAt: decision.time,
          durationMinutes: decision.service.duration,
          notes: params.notes
        });
        break;

      case 'modify':
      case 'updateBooking':
        result = await adapter.updateBooking(
          params.bookingId,
          {
            startAt: decision.time,
            notes: params.notes
          }
        );
        break;

      case 'cancel':
      case 'cancelBooking':
        result = await adapter.cancelBooking(params.bookingId);
        break;

      case 'getBooking':
        result = await adapter.getBooking(params.bookingId);
        break;

      case 'listBookings':
        result = await adapter.listBookings(params.filters);
        break;

      case 'getCustomer':
        result = await adapter.getCustomer(params.customerId);
        break;

      case 'createCustomer':
        result = await adapter.createCustomer(params.customerData);
        break;

      case 'searchCustomers':
        result = await adapter.searchCustomers(params.query);
        break;

      case 'getServices':
        result = await adapter.getServices();
        break;

      case 'getService':
        result = await adapter.getService(params.serviceId);
        break;

      case 'getStaff':
        result = await adapter.getStaff();
        break;

      case 'validateConnection':
        result = await adapter.validateConnection();
        break;

      default:
        return Response.json({ error: 'Invalid action' }, { status: 400 });
    }

    // 3️⃣ LOLA responds (with personality)
    const lolaMessage = formatLolaResponse(action, result, decision);
    
    return Response.json({
      agent: 'lola',
      status: 'success',
      provider: activePlatform,
      action,
      result,
      message: lolaMessage,
      suggestedAddOns: decision.suggestedAddOns,
      priority: decision.priority,
      tone: 'valley'
    });

  } catch (error) {
    // SECURE LOGGING: Redact sensitive data
    const safeError = error.message?.replace(/Bearer\s+[\w-]+/g, 'Bearer [REDACTED]');
    console.error('Universal booking error:', safeError);
    
    return Response.json({
      agent: 'lola',
      status: 'error',
      message: "Heyyy 💕 something weird happened — let me handle it.",
      error: safeError
    }, { status: 500 });
  }
});