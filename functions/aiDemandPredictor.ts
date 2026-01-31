import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fetch past 90 days of bookings from Square
    const bookingsRes = await base44.functions.invoke('squareGetBookings', {});
    
    if (!bookingsRes.data.bookings) {
      return Response.json({
        prediction: 'Insufficient data',
        recommendations: []
      });
    }

    const bookings = bookingsRes.data.bookings;

    // Get services catalog
    const servicesRes = await base44.functions.invoke('squareGetServices', {});
    const services = servicesRes.data.services || [];

    // AI demand analysis
    const analysisRes = await base44.integrations.Core.InvokeLLM({
      prompt: `You are a business intelligence AI for a luxury salon.

Historical Booking Data (last 90 days):
${JSON.stringify(bookings.slice(0, 100), null, 2)}

Available Services:
${JSON.stringify(services, null, 2)}

Task: Analyze booking patterns and predict demand for the next 30 days.

Analyze:
1. Peak booking days/times
2. Service popularity trends
3. Seasonal patterns
4. Capacity utilization
5. Growth trajectory

Provide actionable scheduling optimization recommendations.`,
      response_json_schema: {
        type: 'object',
        properties: {
          peak_hours: {
            type: 'array',
            items: { type: 'string' }
          },
          peak_days: {
            type: 'array',
            items: { type: 'string' }
          },
          trending_services: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                service_name: { type: 'string' },
                trend: { type: 'string' },
                recommendation: { type: 'string' }
              }
            }
          },
          capacity_analysis: { type: 'string' },
          scheduling_recommendations: {
            type: 'array',
            items: { type: 'string' }
          },
          predicted_demand_next_30_days: { type: 'string' }
        }
      }
    });

    return Response.json({
      prediction: analysisRes,
      data_points: bookings.length,
      analysis_period: '90 days'
    });

  } catch (error) {
    console.error('AI demand prediction error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});