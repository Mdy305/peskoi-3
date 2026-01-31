import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

/**
 * Helper function to get valid OAuth token for Square API calls
 * Returns: { token, locationId, isSandbox } or throws error
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Find active OAuth connection
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        error: 'SYSTEM BLOCKED — Square OAuth not connected',
        requires_oauth: true
      }, { status: 403 });
    }

    const connection = connections[0];

    // Check token expiration
    const expiresAt = new Date(connection.token_expires_at);
    const now = new Date();

    if (expiresAt < now) {
      return Response.json({
        error: 'SYSTEM BLOCKED — Token expired',
        requires_reconnect: true
      }, { status: 403 });
    }

    return Response.json({
      token: connection.access_token,
      locationId: connection.location_id,
      merchantId: connection.merchant_id,
      isSandbox: connection.is_sandbox
    });

  } catch (error) {
    console.error('Get OAuth token error:', error);
    return Response.json({
      error: error.message
    }, { status: 500 });
  }
});