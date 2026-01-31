import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get Square data
    const [bookingsRes, customersRes] = await Promise.all([
      base44.functions.invoke('squareGetBookings', {}),
      base44.functions.invoke('squareGetCustomers', {})
    ]);

    const bookings = bookingsRes.data?.bookings || [];
    const customers = customersRes.data?.customers || [];

    if (customers.length === 0) {
      return Response.json({
        segments: [],
        message: 'No client data available'
      });
    }

    // Build comprehensive client profiles
    const clientProfiles = customers.map(customer => {
      const customerBookings = bookings.filter(b => b.customer_id === customer.id);
      const completedBookings = customerBookings.filter(b => b.status === 'COMPLETED');
      
      const lastBooking = customerBookings.sort((a, b) => 
        new Date(b.start_at) - new Date(a.start_at)
      )[0];
      
      const daysSinceLastVisit = lastBooking 
        ? Math.floor((Date.now() - new Date(lastBooking.start_at).getTime()) / (1000 * 60 * 60 * 24))
        : 999;

      const totalRevenue = completedBookings.reduce((sum, b) => {
        return sum + (b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0);
      }, 0) / 100;

      const services = completedBookings.map(b => 
        b.appointment_segments?.[0]?.service_variation_version?.name
      ).filter(Boolean);

      return {
        id: customer.id,
        name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim(),
        phone: customer.phone_number,
        email: customer.email_address,
        total_visits: completedBookings.length,
        lifetime_value: totalRevenue,
        days_since_last_visit: daysSinceLastVisit,
        services_history: services,
        last_service: services[services.length - 1]
      };
    });

    // AI-powered dynamic segmentation
    const segmentationPrompt = `You are an elite salon retention strategist. Analyze this client data and create dynamic segments with tailored campaign strategies.

CLIENT DATA:
${JSON.stringify(clientProfiles, null, 2)}

TASK:
Create 4-6 HIGH-VALUE segments based on:
1. Predicted Lifetime Value (LTV)
2. Churn Risk
3. Service History Patterns
4. Engagement Level

For EACH segment:
1. Define clear criteria (LTV range, days since visit, visit frequency, etc.)
2. Calculate predicted churn risk (0-100)
3. Determine best channel (SMS, email, voice, WhatsApp)
4. Create tailored strategy aligned with PESKOI rules:
   - NO SPAM: Only contact with genuine value
   - CONTEXT-DRIVEN: Based on actual behavior
   - MULTI-CHANNEL: Different channels for different segments
   - LUXURY TONE: Exclusive, not salesy

SEGMENTS TO CONSIDER:
- VIP Champions (High LTV, loyal, active)
- At-Risk VIPs (High LTV, overdue visits)
- Rising Stars (Growing LTV, increasing frequency)
- Dormant High-Value (Good history, long absence)
- Regular Maintenance (Steady, predictable)
- One-Time Visitors (Low engagement, reactivation opportunity)

Return JSON:`;

    const aiSegmentation = await base44.integrations.Core.InvokeLLM({
      prompt: segmentationPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          segments: {
            type: "array",
            items: {
              type: "object",
              properties: {
                segment_name: { type: "string" },
                description: { type: "string" },
                criteria: {
                  type: "object",
                  properties: {
                    min_ltv: { type: "number" },
                    max_ltv: { type: "number" },
                    days_since_visit_min: { type: "number" },
                    days_since_visit_max: { type: "number" },
                    min_visits: { type: "number" }
                  }
                },
                predicted_churn_risk: { type: "number" },
                client_count: { type: "number" },
                total_ltv: { type: "number" },
                campaign_strategy: {
                  type: "object",
                  properties: {
                    objective: { type: "string" },
                    channel: { 
                      type: "string",
                      enum: ["sms", "email", "whatsapp", "voice"]
                    },
                    timing: { type: "string" },
                    offer_type: { type: "string" },
                    message_tone: { type: "string" },
                    sample_message: { type: "string" }
                  }
                },
                expected_outcomes: {
                  type: "object",
                  properties: {
                    estimated_conversion: { type: "number" },
                    estimated_revenue: { type: "number" },
                    risk_mitigation: { type: "string" }
                  }
                }
              }
            }
          }
        }
      }
    });

    // Match clients to segments
    const segmentsWithClients = aiSegmentation.segments.map(segment => {
      const matchingClients = clientProfiles.filter(client => {
        const criteria = segment.criteria;
        const ltv = client.lifetime_value;
        const days = client.days_since_last_visit;
        const visits = client.total_visits;

        const ltvMatch = (!criteria.min_ltv || ltv >= criteria.min_ltv) && 
                        (!criteria.max_ltv || ltv <= criteria.max_ltv);
        const daysMatch = (!criteria.days_since_visit_min || days >= criteria.days_since_visit_min) &&
                         (!criteria.days_since_visit_max || days <= criteria.days_since_visit_max);
        const visitsMatch = !criteria.min_visits || visits >= criteria.min_visits;

        return ltvMatch && daysMatch && visitsMatch;
      });

      return {
        ...segment,
        client_count: matchingClients.length,
        total_ltv: matchingClients.reduce((sum, c) => sum + c.lifetime_value, 0),
        clients: matchingClients.slice(0, 20) // Top 20 for preview
      };
    });

    // Save segments to database
    for (const segment of segmentsWithClients) {
      await base44.asServiceRole.entities.ClientSegment.create({
        segment_name: segment.segment_name,
        criteria: segment.criteria,
        estimated_size: segment.client_count,
        is_active: true
      });
    }

    return Response.json({
      segments: segmentsWithClients,
      total_clients: clientProfiles.length,
      total_analyzed_ltv: clientProfiles.reduce((sum, c) => sum + c.lifetime_value, 0)
    });

  } catch (error) {
    console.error('Dynamic segmentation error:', error);
    return Response.json(
      { error: error.message || 'Failed to generate segments' },
      { status: 500 }
    );
  }
});