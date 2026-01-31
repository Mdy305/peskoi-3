import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get all active Square connections
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        success: false,
        error: 'No active Square connections found'
      });
    }

    const syncResults = [];

    for (const connection of connections) {
      try {
        // 1. Sync bookings
        const bookingsRes = await syncBookings(base44, connection);
        
        // 2. Sync customers
        const customersRes = await syncCustomers(base44, connection);
        
        // 3. Sync catalog items
        const catalogRes = await syncCatalog(base44, connection);

        syncResults.push({
          merchant_id: connection.merchant_id,
          location: connection.location_name,
          success: true,
          bookings: bookingsRes,
          customers: customersRes,
          catalog: catalogRes,
          synced_at: new Date().toISOString()
        });

        // Update last sync timestamp
        await base44.asServiceRole.entities.SquareConnection.update(connection.id, {
          last_sync: new Date().toISOString()
        });

      } catch (error) {
        syncResults.push({
          merchant_id: connection.merchant_id,
          success: false,
          error: error.message
        });
      }
    }

    return Response.json({
      success: true,
      synced_connections: syncResults.filter(r => r.success).length,
      total_connections: connections.length,
      results: syncResults,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error('Daily sync error:', error);
    return Response.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
});

async function syncBookings(base44, connection) {
  const baseUrl = connection.is_sandbox
    ? 'https://connect.squareupsandbox.com'
    : 'https://connect.squareup.com';

  let accessToken = connection.access_token;
  
  // Fetch last 30 days of bookings
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 30);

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

  if (bookingsResponse.status === 401) {
    const refreshRes = await fetch(`${baseUrl}/oauth2/token`, {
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
    throw new Error('Failed to fetch Square bookings');
  }

  const bookingsData = await bookingsResponse.json();
  const squareBookings = bookingsData.bookings || [];

  const existingAppointments = await base44.asServiceRole.entities.Appointment.filter({
    merchant_id: connection.merchant_id
  });

  let synced = 0;
  let updated = 0;

  for (const booking of squareBookings) {
    if (!booking.start_at) continue;

    const existingAppointment = existingAppointments.find(
      a => a.square_booking_id === booking.id
    );

    const appointmentData = {
      merchant_id: connection.merchant_id,
      square_booking_id: booking.id,
      client_name: booking.customer_id ? 'Square Customer' : 'Unknown',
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
      notes: `Synced from Square`
    };

    if (existingAppointment) {
      if (existingAppointment.status !== appointmentData.status) {
        await base44.asServiceRole.entities.Appointment.update(
          existingAppointment.id,
          { status: appointmentData.status }
        );
        updated++;
      }
    } else {
      await base44.asServiceRole.entities.Appointment.create(appointmentData);
      synced++;
    }
  }

  return { synced, updated, total: squareBookings.length };
}

async function syncCustomers(base44, connection) {
  const baseUrl = connection.is_sandbox
    ? 'https://connect.squareupsandbox.com'
    : 'https://connect.squareup.com';

  const customersResponse = await fetch(
    `${baseUrl}/v2/customers`,
    {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${connection.access_token}`,
        'Square-Version': '2024-12-18'
      }
    }
  );

  if (!customersResponse.ok) {
    throw new Error('Failed to fetch Square customers');
  }

  const customersData = await customersResponse.json();
  const customers = customersData.customers || [];

  let synced = 0;

  for (const customer of customers) {
    const existingProfiles = await base44.asServiceRole.entities.CustomerProfile.filter({
      merchant_id: connection.merchant_id,
      square_customer_id: customer.id
    });

    if (existingProfiles.length === 0) {
      await base44.asServiceRole.entities.CustomerProfile.create({
        merchant_id: connection.merchant_id,
        square_customer_id: customer.id,
        preferences: {},
        tags: ['new'],
        notes: []
      });
      synced++;
    }
  }

  return { synced, total: customers.length };
}

async function syncCatalog(base44, connection) {
  const baseUrl = connection.is_sandbox
    ? 'https://connect.squareupsandbox.com'
    : 'https://connect.squareup.com';

  const catalogResponse = await fetch(
    `${baseUrl}/v2/catalog/list?types=ITEM`,
    {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${connection.access_token}`,
        'Square-Version': '2024-12-18'
      }
    }
  );

  if (!catalogResponse.ok) {
    throw new Error('Failed to fetch Square catalog');
  }

  const catalogData = await catalogResponse.json();
  const items = catalogData.objects || [];

  return { synced: items.length, total: items.length };
}