import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get merchant_id from user's connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connection = connections[0];
    const merchant_id = connection.merchant_id;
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
          refresh_token: tokenData.refresh_token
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
      return Response.json({ error: 'Failed to fetch Square bookings', details: error }, { status: 500 });
    }

    const bookingsData = await bookingsResponse.json();
    const squareBookings = bookingsData.bookings || [];

    // Get existing PESKOI appointments
    const existingAppointments = await base44.asServiceRole.entities.Appointment.filter({
      merchant_id
    });

    const existingSquareIds = new Set(
      existingAppointments
        .filter(a => a.square_booking_id)
        .map(a => a.square_booking_id)
    );

    let synced = 0;
    let updated = 0;

    // Sync Square bookings to PESKOI
    for (const booking of squareBookings) {
      if (!booking.start_at) continue;

      const existingAppointment = existingAppointments.find(
        a => a.square_booking_id === booking.id
      );

      const appointmentData = {
        merchant_id,
        square_booking_id: booking.id,
        client_name: booking.customer_id ? 'Square Customer' : 'Unknown',
        client_phone: '',
        client_email: '',
        appointment_date: booking.start_at.split('T')[0],
        appointment_time: new Date(booking.start_at).toLocaleTimeString('en-US', { 
          hour: 'numeric', 
          minute: '2-digit', 
          hour12: true 
        }),
        services: booking.appointment_segments?.map(s => s.service_variation_id) || ['Square Service'],
        duration_minutes: booking.appointment_segments?.[0]?.duration_minutes || 60,
        status: booking.status === 'ACCEPTED' ? 'confirmed' : 
                booking.status === 'CANCELLED' ? 'cancelled' : 'scheduled',
        notes: `Synced from Square · ${booking.id}`
      };

      if (existingAppointment) {
        // Update existing appointment if status changed
        if (existingAppointment.status !== appointmentData.status) {
          await base44.asServiceRole.entities.Appointment.update(
            existingAppointment.id,
            { status: appointmentData.status }
          );
          updated++;
        }
      } else {
        // Create new appointment
        await base44.asServiceRole.entities.Appointment.create(appointmentData);
        synced++;
      }
    }

    return Response.json({
      success: true,
      synced,
      updated,
      total: squareBookings.length
    });

  } catch (error) {
    console.error('Square sync error:', error);
    return Response.json({
      error: error.message || 'Failed to sync bookings'
    }, { status: 500 });
  }
});