import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get real outreach data
    const allOutreach = await base44.entities.OutreachAttempt.list();
    const productRecs = await base44.entities.ProductRecommendation.list();
    const reviewReqs = await base44.entities.ReviewRequest.list();
    
    // Get Square bookings for conversion tracking
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsResponse.data?.bookings || [];

    if (allOutreach.length === 0 && productRecs.length === 0 && reviewReqs.length === 0) {
      return Response.json({
        success: true,
        has_data: false,
        message: 'No outreach activity yet'
      });
    }

    // REAL METRICS ONLY
    const totalSent = allOutreach.length + productRecs.length + reviewReqs.length;
    const responded = [
      ...allOutreach.filter(o => o.response_status === 'responded' || o.response_status === 'booked'),
      ...productRecs.filter(p => p.status === 'accepted'),
      ...reviewReqs.filter(r => r.status === 'completed')
    ];
    const booked = allOutreach.filter(o => o.response_status === 'booked');
    
    const responseRate = totalSent > 0 ? (responded.length / totalSent * 100).toFixed(1) : '0';
    const conversionRate = totalSent > 0 ? (booked.length / totalSent * 100).toFixed(1) : '0';

    // Timing performance analysis
    const timingPerformance = {};
    allOutreach.forEach(o => {
      const hour = new Date(o.created_date).getHours();
      if (!timingPerformance[hour]) {
        timingPerformance[hour] = { sent: 0, responded: 0 };
      }
      timingPerformance[hour].sent++;
      if (o.response_status === 'responded' || o.response_status === 'booked') {
        timingPerformance[hour].responded++;
      }
    });

    const hourlyData = Array.from({ length: 24 }, (_, hour) => ({
      hour: `${hour}:00`,
      sent: timingPerformance[hour]?.sent || 0,
      response_rate: timingPerformance[hour] ? 
        ((timingPerformance[hour].responded / timingPerformance[hour].sent) * 100).toFixed(0) : 0
    }));

    // Client engagement segmentation (REAL)
    const clientEngagement = {};
    [...allOutreach, ...productRecs, ...reviewReqs].forEach(comm => {
      const clientId = comm.client_phone || comm.client_email;
      if (!clientId) return;

      if (!clientEngagement[clientId]) {
        clientEngagement[clientId] = {
          client_name: comm.client_name,
          total_messages: 0,
          responses: 0,
          bookings: 0,
          last_engagement: null
        };
      }

      clientEngagement[clientId].total_messages++;
      
      if (comm.response_status === 'responded' || comm.response_status === 'booked' || comm.status === 'accepted' || comm.status === 'completed') {
        clientEngagement[clientId].responses++;
      }
      
      if (comm.response_status === 'booked') {
        clientEngagement[clientId].bookings++;
      }

      const date = new Date(comm.response_date || comm.created_date);
      if (!clientEngagement[clientId].last_engagement || date > new Date(clientEngagement[clientId].last_engagement)) {
        clientEngagement[clientId].last_engagement = date.toISOString();
      }
    });

    // Segment by engagement level
    const segments = {
      high: [],
      medium: [],
      low: [],
      cold: []
    };

    Object.values(clientEngagement).forEach(client => {
      const engagementRate = client.responses / client.total_messages;
      if (engagementRate >= 0.75) segments.high.push(client);
      else if (engagementRate >= 0.5) segments.medium.push(client);
      else if (engagementRate >= 0.25) segments.low.push(client);
      else segments.cold.push(client);
    });

    // Calculate lifetime value for high-engagement clients
    const highValueClients = segments.high.map(client => {
      const clientBookings = bookings.filter(b => 
        b.customer_phone === client.client_phone || 
        b.customer_email === client.client_email
      );
      
      const totalValue = clientBookings.reduce((sum, b) => {
        const amount = b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
        return sum + (amount / 100);
      }, 0);

      return {
        ...client,
        lifetime_value: totalValue,
        total_bookings: clientBookings.length,
        avg_booking_value: clientBookings.length > 0 ? (totalValue / clientBookings.length) : 0
      };
    }).sort((a, b) => b.lifetime_value - a.lifetime_value);

    // Channel performance
    const channelPerformance = {
      sms: { sent: 0, responded: 0 },
      email: { sent: 0, responded: 0 },
      whatsapp: { sent: 0, responded: 0 }
    };

    allOutreach.forEach(o => {
      const channel = o.channel || 'sms';
      if (channelPerformance[channel]) {
        channelPerformance[channel].sent++;
        if (o.response_status === 'responded' || o.response_status === 'booked') {
          channelPerformance[channel].responded++;
        }
      }
    });

    return Response.json({
      success: true,
      has_data: true,
      overview: {
        total_sent: totalSent,
        total_responded: responded.length,
        total_booked: booked.length,
        response_rate: parseFloat(responseRate),
        conversion_rate: parseFloat(conversionRate),
        revenue_generated: booked.reduce((sum, o) => sum + (o.conversion_value || 0), 0)
      },
      timing_performance: hourlyData,
      client_segments: {
        high_engagement: segments.high.length,
        medium_engagement: segments.medium.length,
        low_engagement: segments.low.length,
        cold: segments.cold.length
      },
      high_value_clients: highValueClients.slice(0, 10),
      channel_performance: Object.keys(channelPerformance).map(channel => ({
        channel,
        sent: channelPerformance[channel].sent,
        response_rate: channelPerformance[channel].sent > 0 
          ? ((channelPerformance[channel].responded / channelPerformance[channel].sent) * 100).toFixed(1)
          : '0'
      }))
    });

  } catch (error) {
    console.error('Generate campaign analytics error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});