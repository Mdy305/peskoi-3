import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { booking_id, start_at, customer_note, version } = await req.json();

    // Get active Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox
      ? 'https://connect.squareupsandbox.com'
      : 'https://connect.squareup.com';

    const updateBody = {
      booking: {}
    };

    if (start_at) {
      updateBody.booking.start_at = start_at;
    }

    if (customer_note) {
      updateBody.booking.customer_note = customer_note;
    }

    if (version) {
      updateBody.booking.version = version;
    }

    let accessToken = connection.access_token;
    let response = await fetch(`${baseUrl}/v2/bookings/${booking_id}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify(updateBody)
    });

    // Auto-refresh token if expired
    if (response.status === 401) {
      const refreshRes = await fetch('https://connect.squareup.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: Deno.env.get('SQUARE_APPLICATION_ID'),
          client_secret: Deno.env.get('SQUARE_APPLICATION_SECRET'),
          refresh_token: connection.refresh_token,
          grant_type: 'refresh_token'
        })
      });

      if (refreshRes.ok) {
        const tokenData = await refreshRes.json();
        await base44.asServiceRole.entities.SquareConnection.update(connection.id, {
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          status: 'active'
        });
        accessToken = tokenData.access_token;

        response = await fetch(`${baseUrl}/v2/bookings/${booking_id}`, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Square-Version': '2024-12-18'
          },
          body: JSON.stringify(updateBody)
        });
      }
    }

    if (!response.ok) {
      const error = await response.json();
      console.error('Square booking update error:', error);
      return Response.json({
        error: 'Failed to update booking in Square',
        details: error
      }, { status: response.status });
    }

    const data = await response.json();

    return Response.json({
      booking: data.booking,
      source: 'square'
    });

  } catch (error) {
    console.error('Square update error:', error);
    return Response.json({
      error: error.message || 'Failed to update booking'
    }, { status: 500 });
  }
});