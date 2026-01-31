import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { booking_id, booking_version } = await req.json();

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

    const cancelBody = {
      booking_version: booking_version
    };

    let accessToken = connection.access_token;
    let response = await fetch(`${baseUrl}/v2/bookings/${booking_id}/cancel`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify(cancelBody)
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

        response = await fetch(`${baseUrl}/v2/bookings/${booking_id}/cancel`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Square-Version': '2024-12-18'
          },
          body: JSON.stringify(cancelBody)
        });
      }
    }

    if (!response.ok) {
      const error = await response.json();
      console.error('Square booking cancellation error:', error);
      return Response.json({
        error: 'Failed to cancel booking in Square',
        details: error
      }, { status: response.status });
    }

    const data = await response.json();

    // Update local record
    const localAppointments = await base44.asServiceRole.entities.Appointment.filter({
      square_booking_id: booking_id
    });

    if (localAppointments.length > 0) {
      await base44.asServiceRole.entities.Appointment.update(localAppointments[0].id, {
        status: 'cancelled'
      });
    }

    return Response.json({
      booking: data.booking,
      source: 'square'
    });

  } catch (error) {
    console.error('Square cancel error:', error);
    return Response.json({
      error: error.message || 'Failed to cancel booking'
    }, { status: 500 });
  }
});