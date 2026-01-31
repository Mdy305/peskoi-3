import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { saas_client_id } = await req.json();

    if (!saas_client_id) {
      return Response.json({ error: 'saas_client_id required' }, { status: 400 });
    }

    // Get all conversations
    const conversations = await base44.asServiceRole.entities.WidgetConversation.filter({
      saas_client_id
    });

    // Get all transactions
    const transactions = await base44.asServiceRole.entities.WidgetTransaction.filter({
      saas_client_id,
      status: 'completed'
    });

    // Get feedback communications
    const feedbackComms = await base44.asServiceRole.entities.ScheduledCommunication.filter({
      saas_client_id,
      communication_type: 'feedback',
      status: 'sent'
    });

    // Real-time metrics
    const totalConversations = conversations.length;
    const totalBookings = transactions.length;
    const conversionRate = totalConversations > 0 
      ? ((totalBookings / totalConversations) * 100).toFixed(1)
      : 0;

    const totalRevenue = transactions.reduce((sum, t) => sum + (t.amount_total || 0), 0) / 100;
    const avgBookingValue = totalBookings > 0 ? (totalRevenue / totalBookings).toFixed(0) : 0;

    // Booking breakdown by service
    const serviceBreakdown = {};
    transactions.forEach(t => {
      const service = t.service_booked || 'Unknown';
      if (!serviceBreakdown[service]) {
        serviceBreakdown[service] = { count: 0, revenue: 0 };
      }
      serviceBreakdown[service].count++;
      serviceBreakdown[service].revenue += (t.amount_total || 0) / 100;
    });

    const topServices = Object.entries(serviceBreakdown)
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.revenue - a.revenue);

    // Time-based breakdown (last 7 days)
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    
    const dailyStats = {};
    for (let i = 0; i < 7; i++) {
      const date = new Date(sevenDaysAgo.getTime() + i * 24 * 60 * 60 * 1000);
      const dateKey = date.toISOString().split('T')[0];
      dailyStats[dateKey] = { conversations: 0, bookings: 0, revenue: 0 };
    }

    conversations.forEach(c => {
      const dateKey = c.created_date?.split('T')[0];
      if (dailyStats[dateKey]) {
        dailyStats[dateKey].conversations++;
      }
    });

    transactions.forEach(t => {
      const dateKey = t.created_date?.split('T')[0];
      if (dailyStats[dateKey]) {
        dailyStats[dateKey].bookings++;
        dailyStats[dateKey].revenue += (t.amount_total || 0) / 100;
      }
    });

    const timeSeriesData = Object.entries(dailyStats).map(([date, data]) => ({
      date: new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      ...data
    }));

    // Sentiment analysis from feedback (simple keyword-based)
    const feedbackSentiment = {
      positive: 0,
      neutral: 0,
      negative: 0
    };

    feedbackComms.forEach(comm => {
      const msg = (comm.message_content || '').toLowerCase();
      if (msg.includes('great') || msg.includes('excellent') || msg.includes('love') || msg.includes('amazing')) {
        feedbackSentiment.positive++;
      } else if (msg.includes('bad') || msg.includes('poor') || msg.includes('disappointed')) {
        feedbackSentiment.negative++;
      } else {
        feedbackSentiment.neutral++;
      }
    });

    // Customer insights
    const uniqueCustomers = new Set(conversations.map(c => c.customer_email).filter(Boolean)).size;
    const returningCustomers = transactions.filter(t => {
      const customerBookings = transactions.filter(tx => tx.customer_email === t.customer_email);
      return customerBookings.length > 1;
    }).length;

    return Response.json({
      success: true,
      metrics: {
        total_conversations: totalConversations,
        total_bookings: totalBookings,
        conversion_rate: parseFloat(conversionRate),
        total_revenue: totalRevenue,
        avg_booking_value: parseFloat(avgBookingValue),
        unique_customers: uniqueCustomers,
        returning_customers: returningCustomers
      },
      service_breakdown: topServices,
      time_series: timeSeriesData,
      feedback_sentiment: feedbackSentiment
    });

  } catch (error) {
    console.error('Widget analytics error:', error);
    return Response.json(
      { error: error.message },
      { status: 500 }
    );
  }
});