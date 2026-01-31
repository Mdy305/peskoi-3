import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get Square bookings
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const allBookings = bookingsResponse.data?.bookings || [];

    if (allBookings.length === 0) {
      return Response.json({
        success: true,
        predictions: [],
        message: 'Insufficient data for predictions'
      });
    }

    // Group bookings by client
    const clientData = {};
    allBookings.forEach(booking => {
      const clientId = booking.customer_id || booking.customer_phone || booking.customer_email;
      if (!clientId) return;

      if (!clientData[clientId]) {
        clientData[clientId] = {
          client_name: booking.customer_note || 'Client',
          client_phone: booking.customer_phone,
          client_email: booking.customer_email,
          bookings: [],
          total_spent: 0,
          first_booking_date: null,
          last_booking_date: null
        };
      }

      const bookingDate = new Date(booking.start_at);
      const amount = booking.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
      
      clientData[clientId].bookings.push({
        date: bookingDate,
        amount: amount / 100
      });
      clientData[clientId].total_spent += amount / 100;

      if (!clientData[clientId].first_booking_date || bookingDate < new Date(clientData[clientId].first_booking_date)) {
        clientData[clientId].first_booking_date = bookingDate.toISOString();
      }
      if (!clientData[clientId].last_booking_date || bookingDate > new Date(clientData[clientId].last_booking_date)) {
        clientData[clientId].last_booking_date = bookingDate.toISOString();
      }
    });

    // Calculate predictions for each client
    const predictions = [];

    for (const [clientId, data] of Object.entries(clientData)) {
      if (data.bookings.length < 2) continue;

      const daysSinceFirst = (new Date(data.last_booking_date) - new Date(data.first_booking_date)) / (1000 * 60 * 60 * 24);
      const avgDaysBetweenVisits = daysSinceFirst / (data.bookings.length - 1);
      const avgBookingValue = data.total_spent / data.bookings.length;

      // Predict next 12 months
      const predictedVisits = Math.round(365 / avgDaysBetweenVisits);
      const predicted12MonthLTV = predictedVisits * avgBookingValue;

      // Predict lifetime (3 years)
      const predicted36MonthLTV = predicted12MonthLTV * 3;

      predictions.push({
        client_name: data.client_name,
        client_phone: data.client_phone,
        client_email: data.client_email,
        current_ltv: data.total_spent,
        total_bookings: data.bookings.length,
        avg_booking_value: avgBookingValue,
        avg_days_between_visits: Math.round(avgDaysBetweenVisits),
        predicted_12_month_ltv: predicted12MonthLTV,
        predicted_36_month_ltv: predicted36MonthLTV,
        confidence: data.bookings.length >= 5 ? 'high' : data.bookings.length >= 3 ? 'medium' : 'low'
      });
    }

    // Sort by predicted LTV
    predictions.sort((a, b) => b.predicted_36_month_ltv - a.predicted_36_month_ltv);

    return Response.json({
      success: true,
      predictions: predictions,
      summary: {
        total_clients_analyzed: predictions.length,
        avg_predicted_12m_ltv: predictions.reduce((sum, p) => sum + p.predicted_12_month_ltv, 0) / predictions.length,
        avg_predicted_36m_ltv: predictions.reduce((sum, p) => sum + p.predicted_36_month_ltv, 0) / predictions.length,
        total_predicted_revenue_12m: predictions.reduce((sum, p) => sum + p.predicted_12_month_ltv, 0),
        total_predicted_revenue_36m: predictions.reduce((sum, p) => sum + p.predicted_36_month_ltv, 0)
      }
    });

  } catch (error) {
    console.error('Predict client LTV error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});