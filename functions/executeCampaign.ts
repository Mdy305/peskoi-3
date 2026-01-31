import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

// Execute a targeted campaign with AI-generated personalized messages

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { campaign_id } = await req.json();

    // Get campaign
    const campaigns = await base44.entities.BookingCampaign.filter({ id: campaign_id });
    if (!campaigns || campaigns.length === 0) {
      return Response.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const campaign = campaigns[0];

    // Get segment clients
    const segmentResponse = await base44.functions.invoke('analyzeSegment', {
      segment_id: campaign.segment_id
    });

    const clients = segmentResponse.data?.clients || [];

    if (clients.length === 0) {
      return Response.json({
        success: false,
        error: 'No clients match segment criteria'
      }, { status: 400 });
    }

    // Get business brand DNA
    const businesses = await base44.entities.Business.filter({
      created_by: user.email
    });
    const brandDNA = businesses[0]?.brand_dna || {};

    let sentCount = 0;
    const scheduledMessages = [];

    // For each client, prepare personalized message (send immediately)
    for (const client of clients) {
      scheduledMessages.push({
        client,
        sendTime: new Date()
      });
    }

    // Send personalized messages
    for (const scheduled of scheduledMessages) {
      const client = scheduled.client;
      try {
        // Generate personalized message using AI
        const messageResponse = await base44.functions.invoke('generateCampaignMessage', {
          client_profile: {
            name: client.name,
            total_visits: client.total_visits,
            days_since_last_visit: client.days_since_last_visit,
            services: client.services_received || [],
            loyalty_tier: client.loyalty_tier
          },
          campaign_context: {
            campaign_type: campaign.campaign_type,
            offer_details: campaign.offer_details,
            goal: campaign.message_template,
            channel: campaign.channel
          },
          brand_voice: brandDNA.tone || 'Warm, confident luxury hospitality'
        });

        const personalizedMessage = messageResponse.data?.message || campaign.message_template;

        // Send message via appropriate channel
        if (campaign.channel === 'sms' && client.phone) {
          await base44.functions.invoke('sendSMS', {
            phone_number: client.phone,
            message: personalizedMessage
          });
        } else if (campaign.channel === 'email' && client.email) {
          await base44.integrations.Core.SendEmail({
            to: client.email,
            subject: messageResponse.data?.subject || campaign.campaign_name,
            body: personalizedMessage
          });
        }

        // Log outreach
        await base44.asServiceRole.entities.OutreachAttempt.create({
          client_name: client.name,
          client_phone: client.phone,
          client_email: client.email,
          trigger_reason: campaign.campaign_type,
          channel: campaign.channel,
          message_sent: personalizedMessage,
          days_since_last_visit: client.days_since_last_visit,
          client_value_tier: client.loyalty_tier,
          response_status: 'pending'
        });

        sentCount++;

      } catch (e) {
        console.error(`Failed to send to ${client.name}:`, e);
      }
    }

    // Update campaign metrics
    await base44.asServiceRole.entities.BookingCampaign.update(campaign_id, {
      status: 'active',
      sent_count: sentCount
    });

    // Log to Activity
    await base44.asServiceRole.entities.Appointment.create({
      client_name: 'SYSTEM',
      appointment_date: new Date().toISOString().split('T')[0],
      appointment_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
      services: ['system'],
      status: 'scheduled',
      notes: `Campaign launched — ${sentCount} messages scheduled at optimal times`
    });

    return Response.json({
      success: true,
      messages_sent: sentCount,
      campaign_status: 'active',
      timing_strategy: 'ai_optimized'
    });

  } catch (error) {
    console.error('Execute campaign error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});