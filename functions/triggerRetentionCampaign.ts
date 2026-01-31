import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { analysis_id } = await req.json();

    if (!analysis_id) {
      return Response.json({ error: 'Missing analysis_id' }, { status: 400 });
    }

    // Get the retention analysis
    const analyses = await base44.asServiceRole.entities.ClientRetentionAnalysis.filter({
      id: analysis_id
    });

    if (!analyses || analyses.length === 0) {
      return Response.json({ error: 'Analysis not found' }, { status: 404 });
    }

    const analysis = analyses[0];

    if (analysis.campaign_triggered) {
      return Response.json({ error: 'Campaign already triggered' }, { status: 400 });
    }

    // Generate personalized retention message using AI
    const prompt = `You are SALON CONCIERGE™ crafting a personalized retention message.

CLIENT PROFILE:
- Name: ${analysis.client_name}
- Risk Level: ${analysis.risk_level}
- Days Since Visit: ${analysis.days_since_last_visit}
- Preferred Services: ${analysis.preferred_services?.join(', ')}
- Preferred Stylist: ${analysis.preferred_stylist || 'any'}
- Booking Frequency: ${analysis.booking_frequency}
- Churn Indicators: ${analysis.churn_indicators?.join(', ')}

RETENTION STRATEGY: ${analysis.retention_strategy}
RECOMMENDED ACTION: ${analysis.recommended_action}

Craft a personalized, luxury-tone message that:
1. Feels personal and thoughtful (never generic)
2. References their specific service preferences
3. Includes their preferred stylist if available
4. Implements the retention strategy naturally
5. Is concise (2-3 sentences max)

Examples of tone:
- "Hi Sarah, I noticed you're due for your balayage refresh with Emma. We have a priority spot available this Friday if you'd like me to secure it for you."
- "Hi David, it's been a while since your last visit. I've reserved a complimentary consultation with your preferred stylist to discuss your next look."

Return ONLY valid JSON (no markdown):
{
  "message": "personalized retention message",
  "trigger_reason": "specific reason for outreach"
}`;

    const aiMessage = await base44.integrations.Core.InvokeLLM({
      prompt: prompt,
      response_json_schema: {
        type: "object",
        properties: {
          message: { type: "string" },
          trigger_reason: { type: "string" }
        }
      }
    });

    // Determine channel
    let channel = 'sms';
    if (analysis.client_phone) {
      channel = analysis.lifetime_value > 1000 ? 'whatsapp' : 'sms';
    } else if (analysis.client_email) {
      channel = 'email';
    }

    // Create outreach attempt
    const outreach = await base44.asServiceRole.entities.OutreachAttempt.create({
      client_name: analysis.client_name,
      client_phone: analysis.client_phone || null,
      client_email: analysis.client_email || null,
      trigger_reason: 'vip_inactive', // Use existing enum value
      channel: channel,
      message_sent: aiMessage.message,
      days_since_last_visit: analysis.days_since_last_visit,
      last_service: analysis.preferred_services?.[0] || null,
      suggested_service: analysis.preferred_services?.[0] || null,
      client_value_tier: analysis.lifetime_value > 2000 ? 'vip' : 
                         analysis.lifetime_value > 800 ? 'high' : 'medium',
      response_status: 'pending'
    });

    // Update retention analysis
    await base44.asServiceRole.entities.ClientRetentionAnalysis.update(analysis.id, {
      campaign_triggered: true,
      campaign_result: 'pending'
    });

    // Send the message (via email for now)
    if (analysis.client_email) {
      try {
        await base44.integrations.Core.SendEmail({
          to: analysis.client_email,
          subject: "We'd love to see you again",
          body: aiMessage.message
        });
      } catch (e) {
        console.error('Failed to send retention message:', e);
      }
    }

    return Response.json({
      success: true,
      outreach_id: outreach.id,
      message: aiMessage.message,
      channel: channel
    });

  } catch (error) {
    console.error('Trigger retention campaign error:', error);
    return Response.json(
      { error: error.message || 'Failed to trigger campaign' },
      { status: 500 }
    );
  }
});