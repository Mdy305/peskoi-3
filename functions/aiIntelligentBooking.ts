import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Client as SquareClient } from 'npm:square@39.1.0';
// Import security layer
import { loadTenantContext, createTenantSquareClient, assertTenantIsolation } from './PESKOI_MULTI_TENANT_SECURITY.ts';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const {
      customerName,
      customerPhone,
      customerEmail,
      preferences // { service, stylist, date, time, notes }
    } = await req.json();

    // 1. Secure Tenant Load (RLS enforced)
    let tenantContext;
    try {
      tenantContext = await loadTenantContext(base44, user);
    } catch (e) {
      return Response.json({
        success: false,
        message: 'Square connection required.',
        action: { page: 'ConnectSquare', label: 'Connect' }
      });
    }

    const square = createTenantSquareClient(tenantContext);

    // 2. Fetch Square data (Scoped to tenant)
    // Note: Implicit scoping by access token, but we verify merchantId on response too
    const [servicesRes, teamRes, customersRes] = await Promise.allSettled([
      square.catalogApi.listCatalog(undefined, 'ITEM'),
      square.teamApi.searchTeamMembers({ query: {} }),
      square.customersApi.searchCustomers({
        query: {
          filter: {
            emailAddress: customerEmail ? { exact: customerEmail } : undefined,
            phoneNumber: customerPhone ? { exact: customerPhone } : undefined
          }
        }
      })
    ]);

    const services = servicesRes.status === 'fulfilled'
      ? (servicesRes.value.result.objects || []).filter(s => !s.isDeleted)
      : [];

    // Explicit tenant guard check if possible from object data
    if (services.length > 0 && services[0].merchantId) {
      assertTenantIsolation(tenantContext, services[0].merchantId);
    }

    const team = teamRes.status === 'fulfilled'
      ? (teamRes.value.result.teamMembers || []).filter(t => t.status === 'ACTIVE')
      : [];

    const existingCustomers = customersRes.status === 'fulfilled'
      ? (customersRes.value.result.customers || [])
      : [];

    if (services.length === 0 || team.length === 0) {
      return Response.json({
        success: false,
        message: 'Booking system not fully configured. Please add services and team members in Square.',
        action: { page: 'Settings', label: 'Configure' }
      });
    }

    // 3. Assess customer value tier
    let customerValueTier = 'new';
    let squareCustomerId = null;

    if (existingCustomers.length > 0) {
      const customer = existingCustomers[0];
      squareCustomerId = customer.id;

      // Double check this customer belongs to this merchant (API should enforce, but safe to check)
      // customer object usually doesn't have merchantId in search response, but we trust token scope here.

      // Check booking history
      try {
        const bookingsRes = await square.bookingsApi.listBookings(
          undefined,
          undefined,
          undefined,
          undefined,
          squareCustomerId // Filter by customer
        );
        const bookings = bookingsRes.result.bookings || [];
        const completedBookings = bookings.filter(b => b.status === 'ACCEPTED').length;

        if (completedBookings >= 10) customerValueTier = 'vip';
        else if (completedBookings >= 5) customerValueTier = 'valued';
        else if (completedBookings >= 1) customerValueTier = 'regular';
      } catch (e) {
        console.warn("Could not fetch booking history", e);
      }
    }

    // 4. Use LLM to intelligently match preferences to available options
    const prompt = `You are a luxury salon booking assistant for Tenant ${tenantContext.merchantId}.
A customer wants to book an appointment.

Customer: ${customerName}
Customer Tier: ${customerValueTier}
Preferences: ${JSON.stringify(preferences)}

Available Services: ${services.map(s => `${s.itemData?.name} (ID: ${s.id})`).join(', ')}
Available Team: ${team.map(t => `${t.givenName} ${t.familyName} (ID: ${t.id})`).join(', ')}

Task: Select the BEST matching service and team member. CONSIDER EXACT NAME MATCH FIRST. 
If stylist specified, match that ID.

Return JSON only:
{
  "serviceId": "selected service catalog object ID",
  "serviceName": "service name",
  "teamMemberId": "selected team member ID",
  "teamMemberName": "team member name",
  "reasoning": "brief explanation"
}`;

    const llmRes = await base44.integrations.Core.InvokeLLM({
      prompt,
      response_json_schema: {
        type: 'object',
        properties: {
          serviceId: { type: 'string' },
          serviceName: { type: 'string' },
          teamMemberId: { type: 'string' },
          teamMemberName: { type: 'string' },
          reasoning: { type: 'string' }
        }
      }
    });

    const selection = llmRes;

    // 5. Get availability for selected service/team member
    const service = services.find(s => s.id === selection.serviceId);
    if (!service) {
      return Response.json({
        success: false,
        message: 'Could not match the requested service. Please try again or call use directly.',
        action: null
      });
    }

    // Default duration fallback
    const durationMinutes = service.itemData?.variations?.[0]?.itemVariationData?.serviceDuration || 60 * 60 * 1000;
    const durationMs = typeof durationMinutes === 'number' ? durationMinutes : 3600000;

    // Get availability for next 7 days
    const startDate = preferences?.date
      ? new Date(preferences.date)
      : new Date();

    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 7);

    const searchRequest = {
      query: {
        filter: {
          locationId: tenantContext.locationId,
          segmentFilters: [{
            serviceVariationId: service.itemData?.variations?.[0]?.id,
            teamMemberIdFilter: {
              any: [selection.teamMemberId]
            }
          }],
          startAtRange: {
            startAt: startDate.toISOString(),
            endAt: endDate.toISOString()
          }
        }
      }
    };

    const availabilityRes = await square.bookingsApi.searchAvailability(searchRequest);
    const availabilities = availabilityRes.result.availabilities || [];

    if (availabilities.length === 0) {
      return Response.json({
        success: false,
        message: `No availability found for ${selection.serviceName} with ${selection.teamMemberName} in the next 7 days.`,
        action: { page: 'Calendar', label: 'View Calendar' }
      });
    }

    // 6. Smart slot selection
    let selectedSlot = null;

    if (preferences?.time) {
      // Try to match preferred time
      const preferredTime = preferences.time.toLowerCase();
      selectedSlot = availabilities.find(a => {
        const slotTime = new Date(a.startAt).toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          hour12: true
        }).toLowerCase();
        return slotTime.includes(preferredTime) || preferredTime.includes(slotTime.split(':')[0]);
      });
    }

    // Fallback logic
    if (!selectedSlot) selectedSlot = availabilities[0];

    // 7. Create or get Square customer (if new)
    if (!squareCustomerId && (customerEmail || customerPhone)) {
      const createCustomerRes = await square.customersApi.createCustomer({
        givenName: customerName?.split(' ')[0],
        familyName: customerName?.split(' ').slice(1).join(' '),
        emailAddress: customerEmail,
        phoneNumber: customerPhone,
        referenceId: `PESKOI_USER_${user.id}` // Link to our internal user if applicable
      });
      squareCustomerId = createCustomerRes.result.customer.id;
    }

    // 8. Create booking in Square
    const booking = {
      startAt: selectedSlot.startAt,
      locationId: tenantContext.locationId,
      customerId: squareCustomerId,
      customerNote: preferences?.notes || `Booked via PESKOI AI${customerValueTier === 'vip' ? ' (VIP Priority)' : ''}`,
      appointmentSegments: [{
        durationMinutes: Math.floor(durationMs / 60000),
        serviceVariationId: service.itemData.variations[0].id,
        teamMemberId: selection.teamMemberId,
        serviceVariationVersion: service.itemData.variations[0].version
      }]
    };

    const bookingRes = await square.bookingsApi.createBooking({ booking });
    const createdBooking = bookingRes.result.booking;

    // 9. Store in local database (Audit Trail)
    await base44.asServiceRole.entities.Appointment.create({
      merchant_id: tenantContext.merchantId, // Strict tenant ID
      square_booking_id: createdBooking.id,
      client_name: customerName,
      client_phone: customerPhone,
      client_email: customerEmail,
      stylist: selection.teamMemberName,
      appointment_date: new Date(createdBooking.startAt).toISOString().split('T')[0],
      appointment_time: new Date(createdBooking.startAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
      services: [selection.serviceName],
      status: 'confirmed',
      notes: `AI-booked (Tier: ${customerValueTier})`
    });

    // 10. Return success with booking details
    return Response.json({
      success: true,
      message: `✓ Booked: ${selection.serviceName} with ${selection.teamMemberName} on ${new Date(createdBooking.startAt).toLocaleDateString()}`,
      booking: {
        id: createdBooking.id,
        service: selection.serviceName,
        teamMember: selection.teamMemberName,
        startAt: createdBooking.startAt
      },
      action: { page: 'Appointments', label: 'View Booking' }
    });

  } catch (error) {
    console.error('AI booking error:', error);
    return Response.json({
      success: false,
      message: 'Booking failed. Please try again or use the calendar.',
      action: { page: 'Book', label: 'Manual Booking' },
      error: error.message
    }, { status: 500 });
  }
});