import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get at-risk clients from latest analysis
    const analyses = await base44.asServiceRole.entities.ClientRetentionAnalysis.filter({
      campaign_triggered: false,
      risk_level: { $in: ['high', 'critical'] }
    }, '-churn_risk_score');

    if (analyses.length === 0) {
      return Response.json({ success: true, campaigns_generated: 0 });
    }

    // Get business profile for brand voice
    const businesses = await base44.asServiceRole.entities.Business.list();
    const business = businesses[0];
    const brandVoice = business?.brand_dna?.voice || 'warm, professional, luxury salon';

    // Get timing predictions for each client's segment
    const campaigns = [];

    for (const analysis of analyses.slice(0, 10)) { // Max 10 at a time
      // Predict optimal timing
      const timingRes = await base44.functions.invoke('predictOptimalTiming', {
        segment_criteria: {
          loyalty_tier: analysis.lifetime_value > 2000 ? 'vip' : 
                        analysis.lifetime_value > 800 ? 'high' : 'medium',
          days_since_last_visit_min: analysis.days_since_last_visit - 10,
          days_since_last_visit_max: analysis.days_since_last_visit + 10
        },
        campaign_type: 'retention'
      });

      const timing = timingRes.data?.prediction;

      // Generate personalized message
      const messageRes = await base44.integrations.Core.InvokeLLM({
        prompt: `Generate a personalized retention message for a salon client.

CLIENT: ${analysis.client_name}
SITUATION: ${analysis.churn_indicators.join(', ')}
RECOMMENDED ACTION: ${analysis.recommended_action}
STRATEGY: ${analysis.retention_strategy}
LAST VISIT: ${analysis.days_since_last_visit} days ago
PREFERRED SERVICES: ${analysis.preferred_services?.join(', ') || 'various'}
LIFETIME VALUE: $${analysis.lifetime_value}

BRAND VOICE: ${brandVoice}

RULES:
- Personal, not generic
- Reference their specific services/history
- Warm, never pushy
- One clear call-to-action
- 2-3 sentences max
- NO discounts unless strategy is "special_offer"
- Sign with salon name, not "Sofia" or AI

${analysis.retention_strategy === 'special_offer' ? 'Include: 15% off their next service' : ''}
${analysis.retention_strategy === 'vip_treatment' ? 'Mention: complimentary treatment add-on' : ''}
${analysis.retention_strategy === 'service_suggestion' ? 'Suggest: a new service that complements their history' : ''}

SMS-friendly (under 160 chars if possible).

Return message text only.`,
        response_json_schema: {
          type: "object",
          properties: {
            message: { type: "string" },
            subject: { type: "string" }
          }
        }
      });

      const channel = analysis.client_phone ? 'sms' : 'email';

      // Log AI decision for compliance
      await base44.functions.invoke('logAIDecision', {
        feature: 'retention_campaign',
        ai_model: 'gpt-4',
        input_context: {
          client: analysis.client_name,
          churn_risk: analysis.churn_risk_score,
          indicators: analysis.churn_indicators
        },
        ai_output: {
          strategy: analysis.retention_strategy,
          message: messageRes.message
        },
        user_approved: false,
        user_edited: false,
        final_action: null,
        outcome_status: 'pending'
      });

      // Create campaign draft
      const campaign = await base44.asServiceRole.entities.BookingCampaign.create({
        campaign_name: `Retention: ${analysis.client_name}`,
        segment_id: 'individual',
        campaign_type: 'retention',
        message_template: messageRes.message,
        channel: channel,
        status: 'draft',
        scheduled_date: timing?.next_send_time || null,
        ai_manages_booking: false,
        offer_details: {
          client_name: analysis.client_name,
          client_phone: analysis.client_phone,
          client_email: analysis.client_email,
          retention_analysis_id: analysis.id,
          strategy: analysis.retention_strategy,
          timing_rationale: timing?.timing_rationale || 'Optimal engagement window',
          subject: messageRes.subject || 'We miss you'
        }
      });

      campaigns.push(campaign);
    }

    return Response.json({
      success: true,
      campaigns_generated: campaigns.length,
      campaigns: campaigns.map(c => ({
        id: c.id,
        client: c.campaign_name,
        channel: c.channel,
        scheduled: c.scheduled_date,
        message: c.message_template
      }))
    });

  } catch (error) {
    console.error('Campaign generation error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});