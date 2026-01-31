import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get real Square bookings
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsResponse.data?.bookings || [];

    if (bookings.length === 0) {
      return Response.json({
        success: false,
        message: 'No booking data available'
      });
    }

    // Analyze service performance
    const serviceStats = {};
    let totalRevenue = 0;

    bookings.forEach(booking => {
      const segment = booking.appointment_segments?.[0];
      if (!segment) return;

      const serviceName = segment.service_variation_version?.name;
      const serviceId = segment.service_variation_id;
      const price = segment.service_variation_version?.price_money?.amount || 0;
      const duration = segment.duration_minutes || 0;

      if (!serviceName) return;

      if (!serviceStats[serviceName]) {
        serviceStats[serviceName] = {
          service_id: serviceId,
          name: serviceName,
          bookings: 0,
          revenue: 0,
          avg_price: 0,
          duration_minutes: duration,
          last_booked: null
        };
      }

      serviceStats[serviceName].bookings++;
      serviceStats[serviceName].revenue += price;
      serviceStats[serviceName].last_booked = booking.start_at;
      totalRevenue += price;
    });

    // Calculate averages and sort by popularity
    const services = Object.values(serviceStats).map(s => ({
      ...s,
      avg_price: s.revenue / s.bookings / 100,
      revenue: s.revenue / 100,
      popularity_score: s.bookings,
      revenue_share: totalRevenue > 0 ? (s.revenue / totalRevenue * 100).toFixed(1) : 0
    })).sort((a, b) => b.bookings - a.bookings);

    // AI analysis for insights
    const analysisPrompt = `Analyze these salon service performance metrics and provide strategic insights.

Services Performance:
${JSON.stringify(services, null, 2)}

Total Services: ${services.length}
Total Bookings: ${bookings.length}
Total Revenue: $${(totalRevenue / 100).toFixed(2)}

Analyze:
1. Top performing services by bookings and revenue
2. Underperforming services that may need adjustment
3. Pricing opportunities (services with high demand but low margins)
4. Service gaps (common combinations that could be bundled)
5. New service suggestions based on trends
6. Services to discontinue or reprice

Provide actionable recommendations.`;

    const insights = await base44.integrations.Core.InvokeLLM({
      prompt: analysisPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          top_performers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                service: { type: "string" },
                reason: { type: "string" }
              }
            }
          },
          pricing_opportunities: {
            type: "array",
            items: {
              type: "object",
              properties: {
                service: { type: "string" },
                current_price: { type: "number" },
                suggested_price: { type: "number" },
                reasoning: { type: "string" }
              }
            }
          },
          new_service_suggestions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                service_name: { type: "string" },
                reasoning: { type: "string" },
                estimated_demand: { type: "string" }
              }
            }
          },
          services_to_review: {
            type: "array",
            items: {
              type: "object",
              properties: {
                service: { type: "string" },
                issue: { type: "string" },
                action: { type: "string" }
              }
            }
          }
        }
      }
    });

    return Response.json({
      success: true,
      analysis_date: new Date().toISOString(),
      services: services,
      insights: insights,
      summary: {
        total_services: services.length,
        total_bookings: bookings.length,
        total_revenue: totalRevenue / 100,
        avg_booking_value: bookings.length > 0 ? (totalRevenue / bookings.length / 100).toFixed(2) : 0
      }
    });

  } catch (error) {
    console.error('Analyze service intelligence error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});