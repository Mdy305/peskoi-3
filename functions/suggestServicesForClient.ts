import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { client_id, client_phone, client_email } = await req.json();

    // Get Square bookings for this client
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const allBookings = bookingsResponse.data?.bookings || [];

    const clientBookings = allBookings.filter(b => 
      b.customer_id === client_id ||
      (client_phone && b.customer_phone === client_phone) ||
      (client_email && b.customer_email === client_email)
    );

    if (clientBookings.length === 0) {
      return Response.json({
        suggestions: [],
        reasoning: 'New client - no history available'
      });
    }

    // Get all services
    const servicesResponse = await base44.functions.invoke('squareGetServices', {});
    const allServices = servicesResponse.data?.services || [];

    // Analyze booking patterns
    const serviceHistory = {};
    const lastBooking = clientBookings[0];
    const daysSinceLastVisit = Math.floor((new Date() - new Date(lastBooking.start_at)) / (1000 * 60 * 60 * 24));

    clientBookings.forEach(booking => {
      const serviceName = booking.appointment_segments?.[0]?.service_variation_version?.name;
      if (serviceName) {
        if (!serviceHistory[serviceName]) {
          serviceHistory[serviceName] = {
            count: 0,
            lastDate: null,
            avgDaysBetween: []
          };
        }
        serviceHistory[serviceName].count++;
        serviceHistory[serviceName].lastDate = booking.start_at;
      }
    });

    // Calculate service cycles
    const sortedBookings = clientBookings.sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
    for (let i = 1; i < sortedBookings.length; i++) {
      const serviceName = sortedBookings[i].appointment_segments?.[0]?.service_variation_version?.name;
      if (serviceName && serviceHistory[serviceName]) {
        const daysBetween = Math.floor(
          (new Date(sortedBookings[i].start_at) - new Date(sortedBookings[i-1].start_at)) / (1000 * 60 * 60 * 24)
        );
        serviceHistory[serviceName].avgDaysBetween.push(daysBetween);
      }
    }

    // AI analysis
    const analysisPrompt = `Analyze this salon client's booking history and suggest their next service.

Client History:
${JSON.stringify(serviceHistory, null, 2)}

Days since last visit: ${daysSinceLastVisit}
Last service: ${lastBooking.appointment_segments?.[0]?.service_variation_version?.name}

Available services:
${allServices.map(s => s.name).join(', ')}

Consider:
1. Service maintenance cycles (e.g., color every 6-8 weeks, haircut every 4-6 weeks)
2. Natural progressions (haircut → highlights → color)
3. Seasonal needs
4. Frequency patterns from history

Return top 3 service suggestions with reasoning.`;

    const suggestions = await base44.integrations.Core.InvokeLLM({
      prompt: analysisPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          suggestions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                service: { type: "string" },
                reason: { type: "string" },
                urgency: { type: "string", enum: ["overdue", "due_soon", "future"] },
                estimated_days: { type: "number" }
              }
            }
          }
        }
      }
    });

    return Response.json({
      success: true,
      client_id,
      total_visits: clientBookings.length,
      days_since_last: daysSinceLastVisit,
      suggestions: suggestions.suggestions || []
    });

  } catch (error) {
    console.error('Suggest services error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});