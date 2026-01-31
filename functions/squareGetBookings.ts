import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get active Square connection using merchant_id from user
    if (!user.square_merchant_id) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      merchant_id: user.square_merchant_id,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox
      ? 'https://connect.squareupsandbox.com'
      : 'https://connect.squareup.com';

    // Fetch bookings from Square
    let accessToken = connection.access_token;
    let bookingsResponse = await fetch(
      `${baseUrl}/v2/bookings`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        },
        body: JSON.stringify({
          limit: 100,
          location_id: connection.location_id
        })
      }
    );

    // Auto-refresh token if expired
    if (bookingsResponse.status === 401) {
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

        bookingsResponse = await fetch(
          `${baseUrl}/v2/bookings`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
              'Square-Version': '2024-12-18'
            },
            body: JSON.stringify({
              limit: 100,
              location_id: connection.location_id
            })
          }
        );
      }
    }

    if (!bookingsResponse.ok) {
      const error = await bookingsResponse.text();
      return Response.json({ error: 'Failed to fetch bookings', details: error }, { status: 500 });
    }

    const bookingsData = await bookingsResponse.json();
    const bookings = bookingsData.bookings || [];

    // Filter for upcoming and recent bookings
    const now = new Date();
    const filtered = bookings.filter(b => {
      if (!b.start_at) return false;
      const startDate = new Date(b.start_at);
      return startDate >= now || (now - startDate) / (1000 * 60 * 60 * 24) < 7; // Include last 7 days
    }).sort((a, b) => new Date(a.start_at) - new Date(b.start_at));

    return Response.json({ bookings: filtered });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});