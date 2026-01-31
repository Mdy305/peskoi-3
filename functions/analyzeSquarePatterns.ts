import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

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

    // Fetch last 90 days of bookings
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - 90);

    const bookingsResponse = await fetch(
      `${baseUrl}/v2/bookings`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        },
        body: JSON.stringify({
          limit: 500,
          location_id: connection.location_id
        })
      }
    );

    if (!bookingsResponse.ok) {
      return Response.json({ error: 'Failed to fetch booking history' }, { status: 500 });
    }

    const bookingsData = await bookingsResponse.json();
    const bookings = bookingsData.bookings || [];

    // Filter for completed bookings in last 90 days
    const relevantBookings = bookings.filter(b => {
      if (!b.start_at) return false;
      const startDate = new Date(b.start_at);
      const daysSince = (new Date() - startDate) / (1000 * 60 * 60 * 24);
      return daysSince >= 0 && daysSince <= 90;
    });

    if (relevantBookings.length < 10) {
      return Response.json({ 
        insights: null,
        bookings_analyzed: relevantBookings.length,
        message: `Insufficient data. ${10 - relevantBookings.length} more appointments needed for AI analysis.`
      });
    }

    // Prepare data summary for LLM analysis
    const dataSummary = {
      total_bookings: relevantBookings.length,
      bookings_by_day: {},
      bookings_by_hour: {},
      service_types: {},
      cancellation_rate: 0,
      no_show_rate: 0
    };

    relevantBookings.forEach(booking => {
      const date = new Date(booking.start_at);
      const day = date.toLocaleDateString('en-US', { weekday: 'long' });
      const hour = date.getHours();
      
      dataSummary.bookings_by_day[day] = (dataSummary.bookings_by_day[day] || 0) + 1;
      dataSummary.bookings_by_hour[hour] = (dataSummary.bookings_by_hour[hour] || 0) + 1;

      if (booking.appointment_segments?.[0]?.service_variation_id) {
        const serviceId = booking.appointment_segments[0].service_variation_id;
        dataSummary.service_types[serviceId] = (dataSummary.service_types[serviceId] || 0) + 1;
      }

      if (booking.status === 'CANCELLED_BY_CUSTOMER' || booking.status === 'CANCELLED_BY_SELLER') {
        dataSummary.cancellation_rate++;
      }
      if (booking.status === 'NO_SHOW') {
        dataSummary.no_show_rate++;
      }
    });

    dataSummary.cancellation_rate = (dataSummary.cancellation_rate / relevantBookings.length * 100).toFixed(1);
    dataSummary.no_show_rate = (dataSummary.no_show_rate / relevantBookings.length * 100).toFixed(1);

    // Use LLM to analyze patterns
    const analysis = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are analyzing real salon booking data from Square. Based on the following 90-day booking history, provide concise, actionable insights.

Data Summary:
- Total bookings: ${dataSummary.total_bookings}
- Bookings by day: ${JSON.stringify(dataSummary.bookings_by_day)}
- Bookings by hour: ${JSON.stringify(dataSummary.bookings_by_hour)}
- Service distribution: ${JSON.stringify(dataSummary.service_types)}
- Cancellation rate: ${dataSummary.cancellation_rate}%
- No-show rate: ${dataSummary.no_show_rate}%

Provide insights in this exact JSON format:
{
  "peak_times": "One sentence describing the busiest days and hours",
  "service_trends": "One sentence about most popular services",
  "risk_assessment": "One sentence about cancellation/no-show patterns",
  "recommendation": "One actionable suggestion for optimization"
}

Be factual and specific. No speculation. If data is insufficient for a metric, state "Insufficient data".`,
      response_json_schema: {
        type: "object",
        properties: {
          peak_times: { type: "string" },
          service_trends: { type: "string" },
          risk_assessment: { type: "string" },
          recommendation: { type: "string" }
        }
      }
    });

    return Response.json({
      insights: analysis,
      data_period: '90 days',
      bookings_analyzed: relevantBookings.length
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});