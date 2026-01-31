import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connection = connections[0];
    const merchantId = connection.merchant_id;
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com'
      : 'https://connect.squareup.com';

    // Fetch bookings from Square
    let accessToken = connection.access_token;
    const today = new Date().toISOString().split('T')[0];
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    let bookingsResponse = await fetch(`${baseUrl}/v2/bookings`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        limit: 500,
        location_id: connection.location_id
      })
    });

    // Token refresh if needed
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

        bookingsResponse = await fetch(`${baseUrl}/v2/bookings`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Square-Version': '2024-12-18'
          },
          body: JSON.stringify({
            limit: 500,
            location_id: connection.location_id
          })
        });
      }
    }

    if (!bookingsResponse.ok) {
      throw new Error('Failed to fetch Square bookings');
    }

    const bookingsData = await bookingsResponse.json();
    const allBookings = bookingsData.bookings || [];

    // Calculate KPIs
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const last30Start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const last7Start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const todayBookings = allBookings.filter(b => 
      new Date(b.start_at) >= todayStart
    );

    const last30Bookings = allBookings.filter(b => 
      new Date(b.start_at) >= last30Start
    );

    const last7Bookings = allBookings.filter(b => 
      new Date(b.start_at) >= last7Start
    );

    const completedBookings = allBookings.filter(b => b.status === 'COMPLETED');
    const cancelledBookings = allBookings.filter(b => b.status === 'CANCELLED');
    const noShowBookings = allBookings.filter(b => b.status === 'NO_SHOW');

    // Calculate revenue from completed bookings
    const totalRevenue = completedBookings.reduce((sum, b) => {
      const price = b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
      return sum + (price / 100);
    }, 0);

    const last30Revenue = completedBookings
      .filter(b => new Date(b.start_at) >= last30Start)
      .reduce((sum, b) => {
        const price = b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
        return sum + (price / 100);
      }, 0);

    // Client retention calculation
    const uniqueClients = new Set(completedBookings.map(b => b.customer_id).filter(Boolean));
    const returningClients = new Set();
    const clientVisits = {};

    completedBookings.forEach(b => {
      if (b.customer_id) {
        clientVisits[b.customer_id] = (clientVisits[b.customer_id] || 0) + 1;
        if (clientVisits[b.customer_id] > 1) {
          returningClients.add(b.customer_id);
        }
      }
    });

    const retentionRate = uniqueClients.size > 0 
      ? ((returningClients.size / uniqueClients.size) * 100).toFixed(1)
      : 0;

    // No-show rate
    const totalScheduled = allBookings.filter(b => 
      ['ACCEPTED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(b.status)
    ).length;
    
    const noShowRate = totalScheduled > 0
      ? ((noShowBookings.length / totalScheduled) * 100).toFixed(1)
      : 0;

    // Daily breakdown (last 30 days)
    const dailyBreakdown = [];
    for (let i = 29; i >= 0; i--) {
      const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const dateStr = date.toISOString().split('T')[0];
      
      const dayBookings = allBookings.filter(b => 
        b.start_at?.split('T')[0] === dateStr
      );

      const dayRevenue = dayBookings
        .filter(b => b.status === 'COMPLETED')
        .reduce((sum, b) => {
          const price = b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
          return sum + (price / 100);
        }, 0);

      dailyBreakdown.push({
        date: dateStr,
        bookings: dayBookings.length,
        revenue: dayRevenue,
        completed: dayBookings.filter(b => b.status === 'COMPLETED').length,
        cancelled: dayBookings.filter(b => b.status === 'CANCELLED').length,
        noShow: dayBookings.filter(b => b.status === 'NO_SHOW').length
      });
    }

    // Top services
    const serviceCount = {};
    completedBookings.forEach(b => {
      const serviceName = b.appointment_segments?.[0]?.service_variation_version?.name || 'Unknown';
      serviceCount[serviceName] = (serviceCount[serviceName] || 0) + 1;
    });

    const topServices = Object.entries(serviceCount)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));

    return Response.json({
      success: true,
      kpis: {
        // Today
        today: {
          bookings: todayBookings.length,
          revenue: todayBookings
            .filter(b => b.status === 'COMPLETED')
            .reduce((sum, b) => sum + ((b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0) / 100), 0)
        },
        
        // Last 7 days
        last7Days: {
          bookings: last7Bookings.length,
          avgPerDay: (last7Bookings.length / 7).toFixed(1)
        },

        // Last 30 days
        last30Days: {
          bookings: last30Bookings.length,
          revenue: last30Revenue,
          avgBookingValue: last30Bookings.length > 0 
            ? (last30Revenue / last30Bookings.filter(b => b.status === 'COMPLETED').length).toFixed(0)
            : 0
        },

        // All time
        allTime: {
          totalBookings: allBookings.length,
          completedBookings: completedBookings.length,
          totalRevenue: totalRevenue,
          uniqueClients: uniqueClients.size,
          returningClients: returningClients.size,
          retentionRate: parseFloat(retentionRate),
          noShowRate: parseFloat(noShowRate)
        }
      },
      
      dailyBreakdown,
      topServices,
      
      generatedAt: new Date().toISOString()
    });

  } catch (error) {
    console.error('KPI calculation error:', error);
    return Response.json({ 
      error: error.message 
    }, { status: 500 });
  }
});