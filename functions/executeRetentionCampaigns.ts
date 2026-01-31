import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get approved campaigns ready to send
    const now = new Date();
    const campaigns = await base44.asServiceRole.entities.BookingCampaign.filter({
      status: 'scheduled',
      campaign_type: 'retention'
    });

    if (campaigns.length === 0) {
      return Response.json({ executed: 0 });
    }

    let executed = 0;
    let failed = 0;

    for (const campaign of campaigns) {
      const scheduledDate = campaign.scheduled_date ? new Date(campaign.scheduled_date) : now;
      
      // Skip if not yet time
      if (scheduledDate > now) continue;

      const client = campaign.offer_details;
      
      try {
        // Send via appropriate channel
        if (campaign.channel === 'sms' && client.client_phone) {
          await base44.functions.invoke('sendSMS', {
            to: client.client_phone,
            message: campaign.message_template
          });
        } else if (campaign.channel === 'email' && client.client_email) {
          await base44.integrations.Core.SendEmail({
            to: client.client_email,
            subject: client.subject || 'We miss you',
            body: campaign.message_template
          });
        }

        // Update campaign status
        await base44.asServiceRole.entities.BookingCampaign.update(campaign.id, {
          status: 'active',
          sent_count: (campaign.sent_count || 0) + 1
        });

        // Log outreach attempt
        await base44.asServiceRole.entities.OutreachAttempt.create({
          client_name: client.client_name,
          client_phone: client.client_phone,
          client_email: client.client_email,
          trigger_reason: 'retention_campaign',
          channel: campaign.channel,
          message_sent: campaign.message_template,
          days_since_last_visit: 0,
          last_service: '',
          suggested_service: '',
          client_value_tier: 'standard',
          response_status: 'pending'
        });

        // Mark retention analysis as triggered
        if (client.retention_analysis_id) {
          await base44.asServiceRole.entities.ClientRetentionAnalysis.update(
            client.retention_analysis_id,
            { campaign_triggered: true, campaign_result: 'pending' }
          );
        }

        executed++;
      } catch (error) {
        console.error(`Failed to send campaign ${campaign.id}:`, error);
        failed++;
      }
    }

    return Response.json({
      executed,
      failed,
      total: campaigns.length
    });

  } catch (error) {
    console.error('Campaign execution error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});