import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Find active Square connection for this user
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        connected: false,
        error: 'SYSTEM BLOCKED — Square not connected'
      });
    }

    const connection = connections[0];

    // Check if token is expired
    const expiresAt = new Date(connection.token_expires_at);
    const now = new Date();

    if (expiresAt < now) {
      // Token expired, need to refresh
      return Response.json({
        connected: false,
        error: 'SYSTEM BLOCKED — Token expired',
        requires_refresh: true,
        connection_id: connection.id
      });
    }

    return Response.json({
      connected: true,
      connection: {
        merchant_id: connection.merchant_id,
        location_id: connection.location_id,
        location_name: connection.location_name,
        is_sandbox: connection.is_sandbox,
        last_sync: connection.last_sync
      }
    });

  } catch (error) {
    console.error('Get connection error:', error);
    return Response.json({
      connected: false,
      error: error.message
    }, { status: 500 });
  }
});