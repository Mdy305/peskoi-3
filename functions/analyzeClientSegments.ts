import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get Square data
    const [bookingsRes, customersRes, previousCampaigns] = await Promise.all([
      base44.functions.invoke('squareGetBookings', {}),
      base44.functions.invoke('squareGetCustomers', {}),
      base44.asServiceRole.entities.BookingCampaign.list()
    ]);

    const bookings = bookingsRes.data?.bookings || [];
    const customers = customersRes.data?.customers || [];

    if (bookings.length === 0) {
      return Response.json({ success: false, error: 'No booking data' });
    }

    // Build rich client profiles with behavioral signals
    const clientProfiles = customers.map(customer => {
      const customerBookings = bookings.filter(b => b.customer_id === customer.id);
      const completedBookings = customerBookings.filter(b => b.status === 'COMPLETED');
      
      // Calculate recency
      const sortedBookings = customerBookings.sort((a, b) => 
        new Date(b.start_at) - new Date(a.start_at)
      );
      const lastBooking = sortedBookings[0];
      const daysSinceLastVisit = lastBooking 
        ? Math.floor((Date.now() - new Date(lastBooking.start_at).getTime()) / (1000 * 60 * 60 * 24))
        : 999;

      // Calculate frequency & monetary
      const totalRevenue = completedBookings.reduce((sum, b) => {
        const price = b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
        return sum + price;
      }, 0) / 100;

      const avgTicket = completedBookings.length > 0 ? totalRevenue / completedBookings.length : 0;

      // Behavioral patterns
      const services = completedBookings.map(b => 
        b.appointment_segments?.[0]?.service_variation_version?.name
      ).filter(Boolean);

      const uniqueServices = [...new Set(services)];
      const serviceFrequency = {};
      services.forEach(s => {
        serviceFrequency[s] = (serviceFrequency[s] || 0) + 1;
      });

      // Visit intervals (for churn prediction)
      const visitDates = completedBookings.map(b => new Date(b.start_at)).sort((a, b) => a - b);
      const intervals = [];
      for (let i = 1; i < visitDates.length; i++) {
        intervals.push((visitDates[i] - visitDates[i-1]) / (1000 * 60 * 60 * 24));
      }
      const avgInterval = intervals.length > 0 
        ? intervals.reduce((a, b) => a + b, 0) / intervals.length 
        : 0;

      // Loyalty scoring
      let loyaltyTier = 'standard';
      if (totalRevenue > 2000 && completedBookings.length > 10) loyaltyTier = 'vip';
      else if (totalRevenue > 800 && completedBookings.length > 5) loyaltyTier = 'high';
      else if (totalRevenue > 300 && completedBookings.length > 2) loyaltyTier = 'medium';

      return {
        customer_id: customer.id,
        name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim(),
        phone: customer.phone_number,
        email: customer.email_address,
        total_visits: completedBookings.length,
        days_since_last_visit: daysSinceLastVisit,
        lifetime_value: totalRevenue,
        avg_ticket: avgTicket,
        avg_visit_interval: avgInterval,
        services_received: uniqueServices,
        most_frequent_service: Object.entries(serviceFrequency)
          .sort((a, b) => b[1] - a[1])[0]?.[0] || null,
        loyalty_tier: loyaltyTier,
        is_at_risk: avgInterval > 0 && daysSinceLastVisit > avgInterval * 1.5
      };
    });

    // Calculate campaign ROI for learning
    const campaignMetrics = previousCampaigns
      .filter(c => c.sent_count > 0)
      .map(c => ({
        campaign_type: c.campaign_type,
        segment: c.segment_id,
        conversion_rate: c.sent_count > 0 ? (c.booking_count / c.sent_count) * 100 : 0,
        response_rate: c.sent_count > 0 ? (c.response_count / c.sent_count) * 100 : 0
      }));

    // Advanced AI segmentation with competitive intelligence
    const segmentAnalysis = await base44.integrations.Core.InvokeLLM({
      prompt: `You are an elite salon marketing AI analyzing client behavior to identify high-value, actionable segments.

CLIENT PROFILES:
${JSON.stringify(clientProfiles.slice(0, 100), null, 2)}

PAST CAMPAIGN PERFORMANCE:
${JSON.stringify(campaignMetrics, null, 2)}

TASK: Identify 5-7 segments that maximize:
1. Revenue opportunity (LTV potential)
2. Retention risk (prevent churn)
3. Campaign ROI (based on past performance)
4. Upsell potential (service expansion)

For each segment:
- segment_name: Clear, strategic name
- criteria: Specific filters (days_since_last_visit, loyalty_tier, services, etc.)
- size_estimate: Rough count
- revenue_opportunity: Expected revenue impact
- marketing_rationale: Why this segment matters
- recommended_action: Specific campaign type
- recommended_channel: SMS, email, or WhatsApp
- timing: When to reach out (immediate, weekly, monthly)
- message_strategy: Tone and offer approach
- expected_roi: Based on past campaign data

PRIORITIZE:
- VIP retention (high LTV + inactive)
- At-risk high-value (was frequent, now slipping)
- Upsell ready (single-service clients who could expand)
- New client nurture (1-2 visits, need habits)
- Win-back (90+ days inactive, used to be regulars)

AVOID generic segments. Be surgical and strategic.`,
      response_json_schema: {
        type: "object",
        properties: {
          segments: {
            type: "array",
            items: {
              type: "object",
              properties: {
                segment_name: { type: "string" },
                criteria: { 
                  type: "object",
                  properties: {
                    days_since_last_visit_min: { type: "number" },
                    days_since_last_visit_max: { type: "number" },
                    total_visits_min: { type: "number" },
                    lifetime_value_min: { type: "number" },
                    loyalty_tier: { type: "string" },
                    services_received: { type: "array", items: { type: "string" } },
                    is_at_risk: { type: "boolean" }
                  }
                },
                size_estimate: { type: "number" },
                revenue_opportunity: { type: "number" },
                marketing_rationale: { type: "string" },
                recommended_action: { type: "string" },
                recommended_channel: { type: "string" },
                timing: { type: "string" },
                message_strategy: { type: "string" },
                expected_roi: { type: "number" }
              }
            }
          }
        }
      }
    });

    // Calculate actual segment sizes
    const segments = segmentAnalysis.segments.map(seg => {
      const matchingClients = clientProfiles.filter(client => {
        const c = seg.criteria;
        
        if (c.days_since_last_visit_min !== undefined && client.days_since_last_visit < c.days_since_last_visit_min) return false;
        if (c.days_since_last_visit_max !== undefined && client.days_since_last_visit > c.days_since_last_visit_max) return false;
        if (c.total_visits_min !== undefined && client.total_visits < c.total_visits_min) return false;
        if (c.lifetime_value_min !== undefined && client.lifetime_value < c.lifetime_value_min) return false;
        if (c.loyalty_tier && client.loyalty_tier !== c.loyalty_tier) return false;
        if (c.is_at_risk !== undefined && client.is_at_risk !== c.is_at_risk) return false;
        if (c.services_received && c.services_received.length > 0) {
          const hasService = c.services_received.some(s => 
            client.services_received.some(cs => cs.toLowerCase().includes(s.toLowerCase()))
          );
          if (!hasService) return false;
        }
        
        return true;
      });

      return {
        ...seg,
        actual_size: matchingClients.length,
        actual_revenue_opportunity: matchingClients.reduce((sum, c) => sum + c.lifetime_value, 0),
        sample_clients: matchingClients.slice(0, 5).map(c => ({
          name: c.name,
          ltv: c.lifetime_value,
          visits: c.total_visits,
          days_inactive: c.days_since_last_visit,
          loyalty: c.loyalty_tier
        }))
      };
    }).filter(s => s.actual_size > 0)
      .sort((a, b) => b.actual_revenue_opportunity - a.actual_revenue_opportunity);

    return Response.json({
      success: true,
      total_clients: clientProfiles.length,
      segments,
      insights: {
        total_ltv: clientProfiles.reduce((sum, c) => sum + c.lifetime_value, 0),
        vip_count: clientProfiles.filter(c => c.loyalty_tier === 'vip').length,
        at_risk_count: clientProfiles.filter(c => c.is_at_risk).length,
        avg_ticket: clientProfiles.reduce((sum, c) => sum + c.avg_ticket, 0) / clientProfiles.length
      },
      analysis_date: new Date().toISOString()
    });

  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
});