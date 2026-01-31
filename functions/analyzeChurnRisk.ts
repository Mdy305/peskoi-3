import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get all data sources
    const [bookingsRes, customersRes, previousAnalyses, outreachAttempts, campaigns, feedbackData] = await Promise.all([
      base44.functions.invoke('squareGetBookings', {}),
      base44.functions.invoke('squareGetCustomers', {}),
      base44.asServiceRole.entities.ClientRetentionAnalysis.list(),
      base44.asServiceRole.entities.OutreachAttempt.list(),
      base44.asServiceRole.entities.BookingCampaign.list(),
      base44.asServiceRole.entities.ReviewRequest.filter({ response_received: true })
    ]);

    const bookings = bookingsRes.data?.bookings || [];
    const customers = customersRes.data?.customers || [];

    // Build comprehensive client profiles
    const clientProfiles = customers.map(customer => {
      const customerBookings = bookings.filter(b => b.customer_id === customer.id);
      const completedBookings = customerBookings.filter(b => b.status === 'COMPLETED');
      
      const sortedBookings = customerBookings.sort((a, b) => 
        new Date(b.start_at) - new Date(a.start_at)
      );
      
      const lastBooking = sortedBookings[0];
      const daysSinceLastVisit = lastBooking 
        ? Math.floor((Date.now() - new Date(lastBooking.start_at).getTime()) / (1000 * 60 * 60 * 24))
        : 999;

      // Calculate visit intervals for pattern detection
      const visitDates = completedBookings
        .map(b => new Date(b.start_at))
        .sort((a, b) => a - b);
      
      const intervals = [];
      for (let i = 1; i < visitDates.length; i++) {
        intervals.push((visitDates[i] - visitDates[i-1]) / (1000 * 60 * 60 * 24));
      }
      
      const avgInterval = intervals.length > 0 
        ? intervals.reduce((a, b) => a + b, 0) / intervals.length 
        : 0;

      const totalRevenue = completedBookings.reduce((sum, b) => {
        const price = b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
        return sum + price;
      }, 0) / 100;

      const services = completedBookings.map(b => 
        b.appointment_segments?.[0]?.service_variation_version?.name
      ).filter(Boolean);

      const serviceFrequency = {};
      services.forEach(s => {
        serviceFrequency[s] = (serviceFrequency[s] || 0) + 1;
      });

      // Team member preferences
      const teamMembers = completedBookings.map(b => 
        b.appointment_segments?.[0]?.team_member_id
      ).filter(Boolean);
      
      const teamMemberFrequency = {};
      teamMembers.forEach(t => {
        teamMemberFrequency[t] = (teamMemberFrequency[t] || 0) + 1;
      });

      // Get feedback sentiment
      const clientFeedback = feedbackData.filter(f => 
        f.client_name === `${customer.given_name || ''} ${customer.family_name || ''}`.trim() ||
        f.client_phone === customer.phone_number
      );

      const negativeFeedback = clientFeedback.filter(f => 
        f.rating < 3 || (f.feedback_text && /disappoint|unhappy|poor|bad/i.test(f.feedback_text))
      );

      return {
        customer_id: customer.id,
        name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim(),
        phone: customer.phone_number,
        email: customer.email_address,
        total_visits: completedBookings.length,
        days_since_last_visit: daysSinceLastVisit,
        lifetime_value: totalRevenue,
        avg_booking_interval: avgInterval,
        visit_intervals: intervals,
        services: Object.keys(serviceFrequency),
        most_frequent_service: Object.entries(serviceFrequency)
          .sort((a, b) => b[1] - a[1])[0]?.[0] || null,
        team_member_loyalty: Object.keys(teamMemberFrequency).length === 1,
        is_pattern_breaker: avgInterval > 0 && daysSinceLastVisit > avgInterval * 1.8,
        has_negative_feedback: negativeFeedback.length > 0,
        feedback_summary: negativeFeedback.length > 0 ? negativeFeedback[0].feedback_text : null
      };
    });

    // Calculate retention strategy effectiveness
    const strategyPerformance = {};
    previousAnalyses.forEach(analysis => {
      const strategy = analysis.retention_strategy;
      if (!strategyPerformance[strategy]) {
        strategyPerformance[strategy] = { total: 0, returned: 0, success_rate: 0 };
      }
      strategyPerformance[strategy].total++;
      if (analysis.campaign_result === 'returned') {
        strategyPerformance[strategy].returned++;
      }
    });

    Object.keys(strategyPerformance).forEach(strategy => {
      const data = strategyPerformance[strategy];
      data.success_rate = data.total > 0 ? Math.round((data.returned / data.total) * 100) : 0;
    });

    // Segment-specific performance
    const segmentPerformance = {};
    previousAnalyses.forEach(analysis => {
      let segment = 'medium_value';
      if (analysis.lifetime_value > 2000) segment = 'vip';
      else if (analysis.lifetime_value > 800) segment = 'high_value';
      
      if (!segmentPerformance[segment]) {
        segmentPerformance[segment] = {};
      }
      
      const strategy = analysis.retention_strategy;
      if (!segmentPerformance[segment][strategy]) {
        segmentPerformance[segment][strategy] = { total: 0, returned: 0, success_rate: 0 };
      }
      
      segmentPerformance[segment][strategy].total++;
      if (analysis.campaign_result === 'returned') {
        segmentPerformance[segment][strategy].returned++;
      }
    });

    // Calculate segment success rates
    Object.keys(segmentPerformance).forEach(segment => {
      Object.keys(segmentPerformance[segment]).forEach(strategy => {
        const data = segmentPerformance[segment][strategy];
        data.success_rate = data.total > 0 
          ? Math.round((data.returned / data.total) * 100) 
          : 0;
      });
    });

    // Advanced AI churn prediction with self-learning
    const aiAnalysis = await base44.integrations.Core.InvokeLLM({
      prompt: `You are an elite retention AI that learns from past campaign effectiveness and client behavior patterns.

CLIENT DATA (Top 80 by LTV):
${JSON.stringify(clientProfiles.slice(0, 80), null, 2)}

STRATEGY PERFORMANCE (OVERALL):
${JSON.stringify(strategyPerformance, null, 2)}

SEGMENT-SPECIFIC PERFORMANCE:
${JSON.stringify(segmentPerformance, null, 2)}

YOUR TASK:
1. Identify clients with genuine churn risk (score 40-100)
2. For each at-risk client:
   - Classify segment: vip (>$2000), high_value (>$800), medium_value (rest)
   - Choose PROVEN strategy for that segment (highest success rate)
   - If no historical data, use best overall strategy
   - Provide personalized, specific action (not generic)

BEHAVIORAL SIGNALS:
- Pattern breaker: Used to visit regularly, now overdue
- Service diversity drop: Used to try new services, now stuck on one
- Team member switch: Changed providers (loyalty break)
- Spend decline: Recent visits lower value than historical avg
- No-shows/cancellations: Recent booking reliability issues
- Negative feedback: Client left critical feedback or low ratings

STRATEGIES:
- special_offer: Discount or package (low-mid value clients)
- personal_outreach: Direct call from manager (VIP, upset clients)
- stylist_message: Personal text from their stylist (loyal, high-value)
- vip_treatment: Complimentary add-on (VIP retention)
- service_suggestion: New service intro (diversify single-service clients)

ONLY flag clients with:
- Churn risk score > 40
- Clear, actionable retention opportunity
- Specific reasoning (not vague)

Return JSON:`,
      response_json_schema: {
        type: "object",
        properties: {
          at_risk_clients: {
            type: "array",
            items: {
              type: "object",
              properties: {
                client_name: { type: "string" },
                churn_risk_score: { type: "number" },
                risk_level: { type: "string" },
                client_segment: { type: "string" },
                churn_indicators: { type: "array", items: { type: "string" } },
                retention_strategy: { type: "string" },
                recommended_action: { type: "string" },
                reasoning: { type: "string" },
                urgency: { type: "string" },
                expected_outcome: { type: "string" }
              }
            }
          },
          learning_insights: {
            type: "object",
            properties: {
              most_effective_overall: { type: "string" },
              segment_insights: { type: "string" },
              emerging_patterns: { type: "string" }
            }
          }
        }
      }
    });

    // Create retention analyses
    const analyses = [];
    for (const atRiskClient of aiAnalysis.at_risk_clients || []) {
      const clientData = clientProfiles.find(c => c.name === atRiskClient.client_name);
      if (!clientData) continue;

      let bookingFrequency = "irregular";
      if (clientData.avg_booking_interval < 10) bookingFrequency = "weekly";
      else if (clientData.avg_booking_interval < 20) bookingFrequency = "biweekly";
      else if (clientData.avg_booking_interval < 45) bookingFrequency = "monthly";
      else if (clientData.avg_booking_interval < 120) bookingFrequency = "quarterly";

      const analysis = await base44.asServiceRole.entities.ClientRetentionAnalysis.create({
        client_name: atRiskClient.client_name,
        client_phone: clientData.phone || null,
        client_email: clientData.email || null,
        churn_risk_score: atRiskClient.churn_risk_score,
        risk_level: atRiskClient.risk_level,
        days_since_last_visit: clientData.days_since_last_visit,
        total_visits: clientData.total_visits,
        lifetime_value: clientData.lifetime_value,
        preferred_services: clientData.services.slice(0, 3),
        preferred_stylist: clientData.team_member_loyalty ? "Consistent provider" : null,
        booking_frequency: bookingFrequency,
        churn_indicators: atRiskClient.churn_indicators,
        recommended_action: atRiskClient.recommended_action,
        retention_strategy: atRiskClient.retention_strategy,
        campaign_triggered: false,
        analysis_date: new Date().toISOString().split('T')[0]
      });

      analyses.push(analysis);
    }

    return Response.json({
      analyses_created: analyses.length,
      at_risk_clients: analyses,
      learning_insights: aiAnalysis.learning_insights,
      strategy_performance: strategyPerformance,
      data_quality: {
        total_clients: clientProfiles.length,
        historical_campaigns: previousAnalyses.length,
        confidence: previousAnalyses.length > 20 ? 'high' : previousAnalyses.length > 10 ? 'medium' : 'low'
      }
    });

  } catch (error) {
    console.error('Churn risk analysis error:', error);
    return Response.json(
      { error: error.message || 'Failed to analyze churn risk' },
      { status: 500 }
    );
  }
});