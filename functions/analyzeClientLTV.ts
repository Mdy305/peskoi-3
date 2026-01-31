import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get bookings and customers
    const bookingsRes = await base44.functions.invoke('squareGetBookings', {});
    const customersRes = await base44.functions.invoke('squareGetCustomers', {});
    
    const bookings = bookingsRes.data?.bookings || [];
    const customers = customersRes.data?.customers || [];

    if (bookings.length === 0 || customers.length === 0) {
      return Response.json({
        success: false,
        message: 'Insufficient data for LTV analysis'
      });
    }

    // Calculate per-customer metrics
    const customerMetrics = customers.map(customer => {
      const customerBookings = bookings.filter(b => b.customer_id === customer.id);
      const totalRevenue = customerBookings.reduce((sum, b) => {
        return sum + ((b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0) / 100);
      }, 0);
      
      const dates = customerBookings.map(b => new Date(b.start_at)).sort((a, b) => a - b);
      const firstVisit = dates[0];
      const lastVisit = dates[dates.length - 1];
      const daysSinceFirst = firstVisit ? Math.floor((new Date() - firstVisit) / (1000 * 60 * 60 * 24)) : 0;
      const frequency = daysSinceFirst > 0 ? customerBookings.length / (daysSinceFirst / 30) : 0;

      return {
        name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim() || 'Guest',
        total_visits: customerBookings.length,
        total_revenue: totalRevenue,
        avg_ticket: customerBookings.length > 0 ? totalRevenue / customerBookings.length : 0,
        monthly_frequency: frequency,
        days_since_first: daysSinceFirst
      };
    }).filter(c => c.total_visits > 0);

    // AI segmentation and LTV analysis
    const analysis = await base44.integrations.Core.InvokeLLM({
      prompt: `Analyze these client metrics and provide LTV insights:

Client data:
${JSON.stringify(customerMetrics.slice(0, 50), null, 2)}

Provide:
1. Client segmentation (VIP, High Value, Medium, Standard) with criteria
2. Average LTV by segment
3. Predicted 12-month value for each segment
4. Churn risk indicators
5. Growth opportunities per segment

Base recommendations on actual patterns.`,
      response_json_schema: {
        type: "object",
        properties: {
          segments: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                criteria: { type: "string" },
                client_count: { type: "number" },
                avg_ltv: { type: "number" },
                predicted_12mo_value: { type: "number" },
                characteristics: { type: "string" }
              }
            }
          },
          overall_metrics: {
            type: "object",
            properties: {
              avg_ltv: { type: "number" },
              avg_visit_frequency: { type: "number" },
              avg_ticket: { type: "number" }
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
      clients_analyzed: customerMetrics.length,
      analysis,
      generated_at: new Date().toISOString()
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});