import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Check for active OAuth connections
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    // NO OAUTH TOKENS → BLOCKED
    if (connections.length === 0) {
      return Response.json({
        status: 'BLOCKED',
        connected: false,
        requires_oauth: true,
        message: 'Square OAuth not connected'
      });
    }

    // OAUTH EXISTS → VERIFYING
    const connection = connections[0];

    // Check token expiration
    const expiresAt = new Date(connection.token_expires_at);
    const now = new Date();

    if (expiresAt < now) {
      return Response.json({
        status: 'BLOCKED',
        connected: false,
        requires_reconnect: true,
        message: 'OAuth token expired'
      });
    }

    // Test connection with Square API
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    try {
      const testResponse = await fetch(`${baseUrl}/v2/locations/${connection.location_id}`, {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Square-Version': '2024-12-18'
        }
      });

      if (!testResponse.ok) {
        return Response.json({
          status: 'BLOCKED',
          connected: false,
          requires_reconnect: true,
          message: 'Square API test failed'
        });
      }

      // VERIFICATION PASSED → CONNECTED
      return Response.json({
        status: 'CONNECTED',
        connected: true,
        method: 'oauth',
        mode: connection.is_sandbox ? 'sandbox' : 'production',
        location: {
          id: connection.location_id,
          name: connection.location_name
        },
        merchant_id: connection.merchant_id
      });

    } catch (error) {
      return Response.json({
        status: 'BLOCKED',
        connected: false,
        message: 'Connection verification failed',
        error: error.message
      });
    }

  } catch (error) {
    console.error('Square connection check error:', error);
    return Response.json({
      status: 'BLOCKED',
      connected: false,
      error: error.message
    }, { status: 500 });
  }
});