import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { campaign_id, action, edited_message } = await req.json();

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const campaigns = await base44.asServiceRole.entities.BookingCampaign.filter({ id: campaign_id });
    const campaign = campaigns[0];

    if (!campaign) {
      return Response.json({ error: 'Campaign not found' }, { status: 404 });
    }

    if (action === 'reject') {
      await base44.asServiceRole.entities.BookingCampaign.delete(campaign_id);
      return Response.json({ success: true, action: 'rejected' });
    }

    if (action === 'approve') {
      // Update message if edited
      const finalMessage = edited_message || campaign.message_template;

      // Log human approval for AI compliance
      await base44.functions.invoke('logAIDecision', {
        feature: 'retention_campaign_approval',
        ai_model: 'gpt-4',
        input_context: { campaign_id: campaign.id },
        ai_output: { original_message: campaign.message_template },
        user_approved: true,
        user_edited: !!edited_message,
        final_action: finalMessage,
        outcome_status: 'approved'
      });

      // Update campaign status
      await base44.asServiceRole.entities.BookingCampaign.update(campaign_id, {
        status: 'scheduled',
        message_template: finalMessage
      });

      // Send immediately or schedule
      const now = new Date();
      const scheduledDate = campaign.scheduled_date ? new Date(campaign.scheduled_date) : now;

      if (scheduledDate <= now) {
        // Send now
        const client = campaign.offer_details;
        
        if (campaign.channel === 'sms' && client.client_phone) {
          await base44.functions.invoke('sendSMS', {
            to: client.client_phone,
            message: finalMessage
          });
        } else if (campaign.channel === 'email' && client.client_email) {
          await base44.integrations.Core.SendEmail({
            to: client.client_email,
            subject: campaign.offer_details?.subject || 'We miss you',
            body: finalMessage
          });
        }

        // Mark as sent
        await base44.asServiceRole.entities.BookingCampaign.update(campaign_id, {
          status: 'active',
          sent_count: 1
        });

        // Create outreach attempt
        await base44.asServiceRole.entities.OutreachAttempt.create({
          client_name: client.client_name,
          client_phone: client.client_phone,
          client_email: client.client_email,
          trigger_reason: 'retention_campaign',
          channel: campaign.channel,
          message_sent: finalMessage,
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
            { campaign_triggered: true }
          );
        }
      }

      return Response.json({
        success: true,
        action: 'approved',
        sent: scheduledDate <= now
      });
    }

    return Response.json({ error: 'Invalid action' }, { status: 400 });

  } catch (error) {
    console.error('Campaign approval error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});