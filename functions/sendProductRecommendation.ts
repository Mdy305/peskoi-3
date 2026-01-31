import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { recommendation_id } = await req.json();

    if (!recommendation_id) {
      return Response.json({ error: 'recommendation_id required' }, { status: 400 });
    }

    // Get recommendation
    const recommendations = await base44.asServiceRole.entities.ProductRecommendation.filter({
      id: recommendation_id
    });

    if (recommendations.length === 0) {
      return Response.json({ error: 'Recommendation not found' }, { status: 404 });
    }

    const recommendation = recommendations[0];

    // Check if already sent
    if (recommendation.status === 'sent') {
      return Response.json({ error: 'Already sent' }, { status: 400 });
    }

    // Send via appropriate channel
    if (recommendation.channel === 'email' && recommendation.client_email) {
      await base44.asServiceRole.integrations.Core.SendEmail({
        to: recommendation.client_email,
        subject: 'Product suggestion',
        body: recommendation.message_sent
      });
    } else if (recommendation.channel === 'sms' && recommendation.client_phone) {
      // TODO: Integrate with Twilio SMS when available
      console.log('SMS not yet implemented');
    }

    // Update status
    await base44.asServiceRole.entities.ProductRecommendation.update(recommendation_id, {
      status: 'sent',
      send_time: new Date().toISOString()
    });

    return Response.json({
      success: true,
      sent_via: recommendation.channel
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});