import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get retention analyses with triggered campaigns
    const retentionAnalyses = await base44.asServiceRole.entities.ClientRetentionAnalysis.filter({
      campaign_triggered: true
    });

    // Get outreach attempts
    const outreachAttempts = await base44.asServiceRole.entities.OutreachAttempt.list();

    // Get appointments to track if clients returned
    const appointments = await base44.asServiceRole.entities.Appointment.list('-appointment_date');

    // Build client visit tracking
    const clientLastVisits = {};
    appointments.forEach(apt => {
      const key = apt.client_phone || apt.client_email || apt.client_name;
      if (!clientLastVisits[key]) {
        clientLastVisits[key] = [];
      }
      clientLastVisits[key].push(new Date(apt.appointment_date));
    });

    // Analyze campaign effectiveness
    const strategyPerformance = {
      special_offer: { triggered: 0, returned: 0, declined: 0, no_response: 0 },
      personal_outreach: { triggered: 0, returned: 0, declined: 0, no_response: 0 },
      stylist_message: { triggered: 0, returned: 0, declined: 0, no_response: 0 },
      vip_treatment: { triggered: 0, returned: 0, declined: 0, no_response: 0 },
      service_suggestion: { triggered: 0, returned: 0, declined: 0, no_response: 0 }
    };

    const clientSegments = {
      vip: { triggered: 0, returned: 0 },
      high_value: { triggered: 0, returned: 0 },
      medium_value: { triggered: 0, returned: 0 },
      at_risk: { triggered: 0, returned: 0 }
    };

    const updatedAnalyses = [];

    for (const analysis of retentionAnalyses) {
      if (analysis.campaign_result && analysis.campaign_result !== 'pending') {
        continue; // Skip already processed
      }

      const clientKey = analysis.client_phone || analysis.client_email || analysis.client_name;
      const clientVisits = clientLastVisits[clientKey] || [];
      
      // Sort visits to find last visit before and after campaign
      const sortedVisits = clientVisits.sort((a, b) => a - b);
      const campaignDate = new Date(analysis.created_date);
      const visitsAfterCampaign = sortedVisits.filter(v => v > campaignDate);

      let result = 'no_response';
      if (visitsAfterCampaign.length > 0) {
        const daysSinceCampaign = Math.floor((visitsAfterCampaign[0] - campaignDate) / (1000 * 60 * 60 * 24));
        if (daysSinceCampaign <= 30) {
          result = 'returned';
        }
      } else {
        // Check if enough time has passed to call it declined
        const daysSinceCampaign = Math.floor((new Date() - campaignDate) / (1000 * 60 * 60 * 24));
        if (daysSinceCampaign > 30) {
          result = 'declined';
        }
      }

      // Update analysis with result
      if (result !== 'no_response' || (new Date() - campaignDate) / (1000 * 60 * 60 * 24) > 14) {
        await base44.asServiceRole.entities.ClientRetentionAnalysis.update(analysis.id, {
          campaign_result: result
        });
        updatedAnalyses.push({ ...analysis, campaign_result: result });
      }

      // Track strategy performance
      const strategy = analysis.retention_strategy;
      if (strategyPerformance[strategy]) {
        strategyPerformance[strategy].triggered++;
        if (result === 'returned') strategyPerformance[strategy].returned++;
        else if (result === 'declined') strategyPerformance[strategy].declined++;
        else if (result === 'no_response') strategyPerformance[strategy].no_response++;
      }

      // Track segment performance
      let segment = 'medium_value';
      if (analysis.lifetime_value > 2000) segment = 'vip';
      else if (analysis.lifetime_value > 800) segment = 'high_value';
      else if (analysis.risk_level === 'critical' || analysis.risk_level === 'high') segment = 'at_risk';

      clientSegments[segment].triggered++;
      if (result === 'returned') clientSegments[segment].returned++;
    }

    // Calculate success rates
    const strategyInsights = {};
    Object.entries(strategyPerformance).forEach(([strategy, data]) => {
      const successRate = data.triggered > 0 ? Math.round((data.returned / data.triggered) * 100) : 0;
      strategyInsights[strategy] = {
        ...data,
        success_rate: successRate,
        effectiveness: successRate > 40 ? 'high' : successRate > 20 ? 'medium' : 'low'
      };
    });

    const segmentInsights = {};
    Object.entries(clientSegments).forEach(([segment, data]) => {
      const successRate = data.triggered > 0 ? Math.round((data.returned / data.triggered) * 100) : 0;
      segmentInsights[segment] = {
        ...data,
        success_rate: successRate
      };
    });

    // Use AI to generate adaptive recommendations
    const prompt = `You are a retention optimization AI analyzing campaign effectiveness.

STRATEGY PERFORMANCE:
${JSON.stringify(strategyInsights, null, 2)}

SEGMENT PERFORMANCE:
${JSON.stringify(segmentInsights, null, 2)}

Based on this data, provide:
1. Which strategies work best overall
2. Which strategies work best for each client segment
3. Specific recommendations for improving retention campaigns
4. Patterns you notice in successful vs unsuccessful campaigns

Return ONLY valid JSON:
{
  "best_overall_strategy": "strategy name",
  "segment_recommendations": {
    "vip": "recommended strategy and approach",
    "high_value": "recommended strategy and approach",
    "medium_value": "recommended strategy and approach",
    "at_risk": "recommended strategy and approach"
  },
  "key_insights": ["insight 1", "insight 2", "insight 3"],
  "optimization_tips": ["tip 1", "tip 2", "tip 3"]
}`;

    const aiInsights = await base44.integrations.Core.InvokeLLM({
      prompt: prompt,
      response_json_schema: {
        type: "object",
        properties: {
          best_overall_strategy: { type: "string" },
          segment_recommendations: {
            type: "object",
            properties: {
              vip: { type: "string" },
              high_value: { type: "string" },
              medium_value: { type: "string" },
              at_risk: { type: "string" }
            }
          },
          key_insights: { type: "array", items: { type: "string" } },
          optimization_tips: { type: "array", items: { type: "string" } }
        }
      }
    });

    return Response.json({
      updated_analyses: updatedAnalyses.length,
      strategy_performance: strategyInsights,
      segment_performance: segmentInsights,
      ai_insights: aiInsights
    });

  } catch (error) {
    console.error('Learning from campaigns error:', error);
    return Response.json(
      { error: error.message || 'Failed to learn from campaigns' },
      { status: 500 }
    );
  }
});