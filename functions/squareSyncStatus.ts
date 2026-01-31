import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { Client } from 'npm:square@39.1.0';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get active connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
      status: 'active',
      created_by: user.email 
    });

    if (!connections.length) {
      return Response.json({
        connected: false,
        message: 'No active Square connection'
      });
    }

    const connection = connections[0];
    const isSandbox = connection.is_sandbox || Deno.env.get('SQUARE_ENV') === 'sandbox';

    const client = new Client({
      accessToken: connection.access_token,
      environment: isSandbox ? 'sandbox' : 'production'
    });

    // Check webhook subscriptions
    const appId = Deno.env.get('BASE44_APP_ID');
    const webhookUrl = `https://app.base44.com/api/apps/${appId}/functions/squareRealtimeSync`;

    const { result: subscriptions } = await client.webhookSubscriptionsApi.listWebhookSubscriptions();
    
    const activeWebhook = subscriptions?.subscriptions?.find(sub => 
      sub.notificationUrl === webhookUrl && sub.enabled
    );

    // Get recent sync activity
    const recentAppointments = await base44.asServiceRole.entities.Appointment.filter(
      { merchant_id: connection.merchant_id },
      '-created_date',
      5
    );

    // Count total synced entities
    const [totalAppointments, totalProfiles] = await Promise.all([
      base44.asServiceRole.entities.Appointment.filter({ merchant_id: connection.merchant_id }),
      base44.asServiceRole.entities.CustomerProfile.filter({ merchant_id: connection.merchant_id })
    ]);

    return Response.json({
      connected: true,
      connection: {
        merchant_id: connection.merchant_id,
        location_id: connection.location_id,
        location_name: connection.location_name,
        environment: isSandbox ? 'sandbox' : 'production',
        last_sync: connection.last_sync,
        status: connection.status
      },
      webhook: {
        configured: !!activeWebhook,
        webhook_id: activeWebhook?.id,
        event_types: activeWebhook?.eventTypes || [],
        enabled: activeWebhook?.enabled || false
      },
      sync_stats: {
        total_appointments: totalAppointments.length,
        total_customers: totalProfiles.length,
        recent_activity: recentAppointments.slice(0, 5).map(apt => ({
          id: apt.id,
          client_name: apt.client_name,
          service: apt.services?.[0] || 'Unknown',
          date: apt.appointment_date,
          synced_at: apt.created_date
        }))
      },
      last_check: new Date().toISOString()
    });

  } catch (error) {
    console.error('Sync status error:', error);
    return Response.json({
      error: error.message,
      details: error.toString()
    }, { status: 500 });
  }
});