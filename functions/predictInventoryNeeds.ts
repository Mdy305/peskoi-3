import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get existing insights
    const existingInsights = await base44.entities.InventoryInsight.list('-analysis_date');

    if (existingInsights.length === 0) {
      return Response.json({
        success: true,
        predictions: [],
        message: 'No inventory data to analyze'
      });
    }

    // Get upcoming appointments to predict service demand
    const appointmentsResponse = await base44.functions.invoke('squareGetBookings', {});
    const bookings = appointmentsResponse.data?.bookings || [];

    const upcomingBookings = bookings.filter(b => new Date(b.start_at) > new Date());

    // Predict service demand
    const serviceDemand = {};
    upcomingBookings.forEach(booking => {
      const serviceName = booking.appointment_segments?.[0]?.service_variation_version?.name;
      if (serviceName) {
        serviceDemand[serviceName] = (serviceDemand[serviceName] || 0) + 1;
      }
    });

    // AI prediction analysis
    const predictionPrompt = `Analyze inventory needs based on service demand and current stock levels.

Current Inventory:
${JSON.stringify(existingInsights.map(i => ({
  product: i.product_name,
  current_stock: i.current_stock,
  velocity: i.velocity,
  days_remaining: i.predicted_days_remaining,
  sold_30d: i.total_sold_30d,
  sold_90d: i.total_sold_90d
})), null, 2)}

Upcoming Service Demand (next 30 days):
${JSON.stringify(serviceDemand, null, 2)}

Predict:
1. Which products will run out before typical reorder
2. Which products need increased stock due to service demand
3. Optimal reorder quantities considering lead time
4. Products to reduce/eliminate if stagnant

Return predictions with reasoning.`;

    const predictions = await base44.integrations.Core.InvokeLLM({
      prompt: predictionPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          urgent_reorders: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product: { type: "string" },
                current_stock: { type: "number" },
                suggested_quantity: { type: "number" },
                reasoning: { type: "string" },
                days_until_stockout: { type: "number" }
              }
            }
          },
          demand_based_increases: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product: { type: "string" },
                service_driver: { type: "string" },
                increase_percent: { type: "number" },
                reasoning: { type: "string" }
              }
            }
          },
          reduce_stock: {
            type: "array",
            items: {
              type: "object",
              properties: {
                product: { type: "string" },
                reasoning: { type: "string" }
              }
            }
          }
        }
      }
    });

    return Response.json({
      success: true,
      analysis_date: new Date().toISOString(),
      upcoming_bookings: upcomingBookings.length,
      predictions: predictions
    });

  } catch (error) {
    console.error('Predict inventory needs error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});