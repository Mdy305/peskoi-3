import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Client } from 'npm:square@39.1.0';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get active Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
      status: 'active',
      created_by: user.email 
    });

    if (!connections.length) {
      return Response.json({
        error: 'No active Square connection',
        message: 'Connect Square first'
      }, { status: 400 });
    }

    const connection = connections[0];
    const isSandbox = connection.is_sandbox || Deno.env.get('SQUARE_ENV') === 'sandbox';

    const client = new Client({
      accessToken: connection.access_token,
      environment: isSandbox ? 'sandbox' : 'production'
    });

    // Get webhook notification URL
    const appId = Deno.env.get('BASE44_APP_ID');
    const webhookUrl = `https://app.base44.com/api/apps/${appId}/functions/squareRealtimeSync`;

    // List existing webhooks
    const { result: existingSubscriptions } = await client.webhookSubscriptionsApi.listWebhookSubscriptions();

    // Check if our webhook already exists
    const ourWebhook = existingSubscriptions?.subscriptions?.find(sub => 
      sub.notificationUrl === webhookUrl
    );

    if (ourWebhook) {
      return Response.json({
        status: 'active',
        webhook_id: ourWebhook.id,
        notification_url: webhookUrl,
        event_types: ourWebhook.eventTypes,
        created_at: ourWebhook.createdAt,
        message: 'Webhook already configured'
      });
    }

    // Create new webhook subscription
    const { result } = await client.webhookSubscriptionsApi.createWebhookSubscription({
      subscription: {
        name: 'PESKOI Real-Time Sync',
        eventTypes: [
          'booking.created',
          'booking.updated',
          'customer.created',
          'customer.updated'
        ],
        notificationUrl: webhookUrl,
        apiVersion: '2024-10-17'
      }
    });

    return Response.json({
      status: 'created',
      webhook_id: result.subscription.id,
      notification_url: webhookUrl,
      event_types: result.subscription.eventTypes,
      message: 'Webhook subscription created successfully'
    });

  } catch (error) {
    console.error('Webhook setup error:', error);
    return Response.json({
      error: error.message,
      details: error.errors || error.toString()
    }, { status: 500 });
  }
});