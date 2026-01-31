import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get historical bookings from Square
    const bookingsRes = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsRes.data?.bookings || [];

    if (bookings.length < 10) {
      return Response.json({
        success: false,
        message: 'Insufficient booking history for predictions'
      });
    }

    // Prepare historical data
    const historicalData = bookings.map(b => ({
      date: new Date(b.start_at).toISOString().split('T')[0],
      revenue: (b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0) / 100,
      service: b.appointment_segments?.[0]?.service_variation_version?.name || 'Unknown',
      status: b.status
    }));

    // AI prediction
    const prediction = await base44.integrations.Core.InvokeLLM({
      prompt: `Analyze this salon booking history and predict trends for the next 30 days:

Historical data (last ${bookings.length} bookings):
${JSON.stringify(historicalData, null, 2)}

Provide:
1. Predicted daily booking volume for next 30 days (low/medium/high)
2. Predicted revenue range for next 30 days
3. Peak days/times expected
4. Most in-demand services
5. Booking growth rate (increasing/stable/declining)
6. Recommendations to maximize bookings

Be realistic based on actual patterns.`,
      response_json_schema: {
        type: "object",
        properties: {
          next_30_days_bookings: {
            type: "object",
            properties: {
              predicted_total: { type: "number" },
              daily_average: { type: "number" },
              trend: { type: "string", enum: ["increasing", "stable", "declining"] }
            }
          },
          revenue_forecast: {
            type: "object",
            properties: {
              predicted_total: { type: "number" },
              daily_average: { type: "number" },
              confidence: { type: "string" }
            }
          },
          peak_times: {
            type: "array",
            items: {
              type: "object",
              properties: {
                day: { type: "string" },
                time: { type: "string" },
                reason: { type: "string" }
              }
            }
          },
          top_services: {
            type: "array",
            items: { type: "string" }
          },
          recommendations: {
            type: "array",
            items: { type: "string" }
          }
        }
      }
    });

    return Response.json({
      success: true,
      analyzed_bookings: bookings.length,
      prediction,
      generated_at: new Date().toISOString()
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});