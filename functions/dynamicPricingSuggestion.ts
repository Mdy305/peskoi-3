import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { service_id, date, time, stylist_id } = await req.json();

    // Get base service price from Square
    const servicesResponse = await base44.functions.invoke('squareGetServices', {});
    const services = servicesResponse.data?.services || [];
    const service = services.find(s => s.id === service_id);

    if (!service) {
      return Response.json({ error: 'Service not found' }, { status: 404 });
    }

    const basePrice = service.variations?.[0]?.price_money?.amount || 0;

    // Get all bookings for demand analysis
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const allBookings = bookingsResponse.data?.bookings || [];

    // Analyze demand patterns
    const requestedDate = new Date(date);
    const requestedHour = parseInt(time.split(':')[0]);
    const dayOfWeek = requestedDate.getDay();

    // Count bookings by hour and day
    const hourDemand = {};
    const dayDemand = {};
    const stylistUtilization = {};

    allBookings.forEach(booking => {
      const bookingDate = new Date(booking.start_at);
      const hour = bookingDate.getHours();
      const day = bookingDate.getDay();
      const stylist = booking.appointment_segments?.[0]?.team_member_id;

      hourDemand[hour] = (hourDemand[hour] || 0) + 1;
      dayDemand[day] = (dayDemand[day] || 0) + 1;
      if (stylist) {
        stylistUtilization[stylist] = (stylistUtilization[stylist] || 0) + 1;
      }
    });

    // Calculate utilization rate for requested slot
    const avgHourlyBookings = Object.values(hourDemand).reduce((a, b) => a + b, 0) / Object.keys(hourDemand).length;
    const requestedHourDemand = hourDemand[requestedHour] || 0;
    const demandRatio = requestedHourDemand / avgHourlyBookings;

    // Stylist demand
    const stylistDemand = stylistUtilization[stylist_id] || 0;
    const avgStylistDemand = Object.values(stylistUtilization).reduce((a, b) => a + b, 0) / Object.keys(stylistUtilization).length;
    const stylistRatio = stylistDemand / avgStylistDemand;

    // AI pricing analysis
    const pricingPrompt = `Analyze optimal pricing for this salon service booking.

Base Price: $${(basePrice / 100).toFixed(2)}
Service: ${service.name}
Requested Day: ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayOfWeek]}
Requested Time: ${time}

Demand Data:
- This hour typically has ${requestedHourDemand} bookings (${demandRatio > 1 ? 'high' : 'normal'} demand)
- This day typically has ${dayDemand[dayOfWeek] || 0} bookings
- Stylist utilization: ${stylistRatio > 1 ? 'high' : 'normal'}

Consider:
1. Peak vs off-peak pricing
2. Stylist expertise premium
3. Day of week demand
4. Time of day demand
5. Never suggest below base price
6. Keep adjustments subtle (max 15%)

Return suggested price and reasoning.`;

    const pricing = await base44.integrations.Core.InvokeLLM({
      prompt: pricingPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          suggested_price: { type: "number" },
          adjustment_percent: { type: "number" },
          reasoning: { type: "string" },
          demand_level: { type: "string", enum: ["low", "normal", "high", "peak"] }
        }
      }
    });

    return Response.json({
      success: true,
      base_price: basePrice / 100,
      suggested_price: pricing.suggested_price,
      adjustment: pricing.adjustment_percent,
      reasoning: pricing.reasoning,
      demand_level: pricing.demand_level
    });

  } catch (error) {
    console.error('Dynamic pricing error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});