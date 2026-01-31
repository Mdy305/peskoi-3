import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const health = {
      square_connection: { status: 'disconnected', details: null },
      webhook_signature: { status: 'unknown', configured: false },
      booking_success_rate: { rate: 0, total: 0, successful: 0, failed: 0 },
      last_checked: new Date().toISOString()
    };

    // Check Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length > 0) {
      const connection = connections[0];
      const baseUrl = connection.is_sandbox
        ? 'https://connect.squareupsandbox.com'
        : 'https://connect.squareup.com';

      // Test token validity with merchant API call
      const testRes = await fetch(`${baseUrl}/v2/merchants/${connection.merchant_id}`, {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Square-Version': '2024-12-18'
        }
      });

      if (testRes.ok) {
        const merchantData = await testRes.json();
        health.square_connection = {
          status: 'active',
          details: {
            merchant_id: connection.merchant_id,
            location_id: connection.location_id,
            business_name: merchantData.merchant?.business_name,
            is_sandbox: connection.is_sandbox,
            token_expires_at: connection.token_expires_at,
            last_sync: connection.last_sync
          }
        };
      } else if (testRes.status === 401) {
        health.square_connection = {
          status: 'expired',
          details: { message: 'Token expired, needs refresh' }
        };
      } else {
        health.square_connection = {
          status: 'error',
          details: { message: 'Failed to verify token' }
        };
      }
    }

    // Check webhook signature
    const webhookKey = Deno.env.get('SQUARE_WEBHOOK_SIGNATURE_KEY');
    health.webhook_signature = {
      status: webhookKey ? 'configured' : 'missing',
      configured: !!webhookKey
    };

    // Calculate booking success rate
    const appointments = await base44.asServiceRole.entities.Appointment.filter({
      created_by: user.email
    });

    const total = appointments.length;
    const successful = appointments.filter(a => 
      a.status === 'scheduled' || a.status === 'confirmed' || a.status === 'completed'
    ).length;
    const failed = appointments.filter(a => 
      a.status === 'cancelled' || a.status === 'no-show'
    ).length;

    health.booking_success_rate = {
      rate: total > 0 ? Math.round((successful / total) * 100) : 0,
      total,
      successful,
      failed
    };

    return Response.json(health);

  } catch (error) {
    console.error('Health check error:', error);
    return Response.json(
      { error: error.message || 'Failed to check system health' },
      { status: 500 }
    );
  }
});