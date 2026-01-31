import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get Square connection using merchant_id from user
    if (!user.square_merchant_id) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      merchant_id: user.square_merchant_id,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({ error: 'No Square connection' }, { status: 400 });
    }

    const connection = connections[0];
    const isSandbox = connection.is_sandbox;
    const baseUrl = isSandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    // Fetch bookings
    const bookingsRes = await fetch(`${baseUrl}/v2/bookings`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${connection.access_token}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        limit: 100
      })
    });

    if (!bookingsRes.ok) {
      return Response.json({ error: 'Failed to fetch bookings' }, { status: 400 });
    }

    const bookingsData = await bookingsRes.json();
    const bookings = bookingsData.bookings || [];

    // Fetch customers
    const customersRes = await fetch(`${baseUrl}/v2/customers?limit=100`, {
      headers: {
        'Authorization': `Bearer ${connection.access_token}`,
        'Square-Version': '2024-12-18'
      }
    });

    const customersData = customersRes.ok ? await customersRes.json() : { customers: [] };
    const customers = customersData.customers || [];

    // Calculate metrics
    const now = new Date();
    const today = now.toISOString().split('T')[0];
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const upcomingBookings = bookings.filter(b => {
      const startAt = new Date(b.start_at);
      return startAt >= now && b.status !== 'CANCELLED';
    });

    const todayBookings = bookings.filter(b => {
      const startAt = new Date(b.start_at);
      return startAt.toISOString().split('T')[0] === today && b.status !== 'CANCELLED';
    });

    const recentCustomers = customers.filter(c => {
      const created = new Date(c.created_at);
      return created >= thirtyDaysAgo;
    });

    // Calculate revenue (from completed bookings)
    let totalRevenue = 0;
    bookings.forEach(b => {
      if (b.status === 'ACCEPTED' || b.status === 'PENDING') {
        b.appointment_segments?.forEach(seg => {
          const price = seg.service_variation_version?.price_money?.amount || 0;
          totalRevenue += price;
        });
      }
    });
    totalRevenue = totalRevenue / 100; // Convert cents to dollars

    return Response.json({
      upcomingBookings: upcomingBookings.length,
      todayBookings: todayBookings.length,
      newCustomers: recentCustomers.length,
      totalRevenue: Math.round(totalRevenue),
      totalCustomers: customers.length,
      totalBookings: bookings.filter(b => b.status !== 'CANCELLED').length
    });

  } catch (error) {
    console.error('Metrics error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});