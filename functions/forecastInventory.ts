import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get booking trends and inventory insights
    const bookingsRes = await base44.functions.invoke('squareGetBookings', {});
    const inventoryData = await base44.entities.InventoryInsight.list();
    
    const bookings = bookingsRes.data?.bookings || [];

    if (bookings.length === 0) {
      return Response.json({
        success: false,
        message: 'Insufficient booking data for forecasting'
      });
    }

    // Analyze service patterns
    const serviceCounts = {};
    bookings.forEach(b => {
      const service = b.appointment_segments?.[0]?.service_variation_version?.name;
      if (service) {
        serviceCounts[service] = (serviceCounts[service] || 0) + 1;
      }
    });

    const forecastData = {
      upcoming_bookings: bookings.filter(b => new Date(b.start_at) > new Date()).length,
      service_breakdown: serviceCounts,
      current_inventory: inventoryData.map(i => ({
        product: i.product_name,
        current_stock: i.current_stock,
        velocity: i.velocity,
        days_remaining: i.predicted_days_remaining
      }))
    };

    // AI forecast
    const forecast = await base44.integrations.Core.InvokeLLM({
      prompt: `Forecast inventory needs based on salon booking patterns:

Upcoming bookings: ${forecastData.upcoming_bookings}
Service breakdown: ${JSON.stringify(forecastData.service_breakdown, null, 2)}
Current inventory: ${JSON.stringify(forecastData.current_inventory, null, 2)}

Predict:
1. Products that will run low in next 30 days
2. Recommended reorder quantities
3. High-demand products based on services
4. Optimal reorder timing
5. Buffer stock recommendations

Be specific and actionable.`,
      response_json_schema: {
        type: "object",
        properties: {
          reorder_alerts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product: { type: "string" },
                days_until_stockout: { type: "number" },
                recommended_quantity: { type: "number" },
                urgency: { type: "string", enum: ["critical", "high", "medium", "low"] }
              }
            }
          },
          trending_products: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product: { type: "string" },
                reason: { type: "string" }
              }
            }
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
      forecast,
      generated_at: new Date().toISOString()
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});