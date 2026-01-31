import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get real Square bookings
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsResponse.data?.bookings || [];

    if (bookings.length === 0) {
      return Response.json({
        success: false,
        message: 'No booking data available'
      });
    }

    // Get team members
    const teamResponse = await base44.functions.invoke('squareGetTeamMembers', {});
    const teamMembers = teamResponse.data?.team_members || [];

    // Analyze performance by stylist
    const stylistStats = {};

    bookings.forEach(booking => {
      const segment = booking.appointment_segments?.[0];
      if (!segment) return;

      const stylistId = segment.team_member_id;
      if (!stylistId) return;

      const price = segment.service_variation_version?.price_money?.amount || 0;
      const customerId = booking.customer_id;

      if (!stylistStats[stylistId]) {
        stylistStats[stylistId] = {
          stylist_id: stylistId,
          total_bookings: 0,
          total_revenue: 0,
          unique_clients: new Set(),
          repeat_clients: {},
          completed_bookings: 0,
          cancelled_bookings: 0
        };
      }

      stylistStats[stylistId].total_bookings++;
      stylistStats[stylistId].total_revenue += price;

      if (customerId) {
        if (stylistStats[stylistId].unique_clients.has(customerId)) {
          stylistStats[stylistId].repeat_clients[customerId] = 
            (stylistStats[stylistId].repeat_clients[customerId] || 1) + 1;
        }
        stylistStats[stylistId].unique_clients.add(customerId);
      }

      if (booking.status === 'COMPLETED') {
        stylistStats[stylistId].completed_bookings++;
      } else if (booking.status === 'CANCELLED') {
        stylistStats[stylistId].cancelled_bookings++;
      }
    });

    // Calculate metrics and match with team member names
    const stylistPerformance = Object.values(stylistStats).map(stats => {
      const teamMember = teamMembers.find(tm => tm.id === stats.stylist_id);
      const uniqueClientCount = stats.unique_clients.size;
      const repeatClientCount = Object.keys(stats.repeat_clients).length;
      const retentionRate = uniqueClientCount > 0 
        ? (repeatClientCount / uniqueClientCount * 100).toFixed(1)
        : 0;

      return {
        stylist_id: stats.stylist_id,
        stylist_name: teamMember 
          ? `${teamMember.given_name} ${teamMember.family_name}`
          : 'Unknown',
        total_bookings: stats.total_bookings,
        completed_bookings: stats.completed_bookings,
        cancelled_bookings: stats.cancelled_bookings,
        completion_rate: stats.total_bookings > 0
          ? ((stats.completed_bookings / stats.total_bookings) * 100).toFixed(1)
          : 0,
        total_revenue: stats.total_revenue / 100,
        avg_booking_value: stats.total_bookings > 0
          ? (stats.total_revenue / stats.total_bookings / 100).toFixed(2)
          : 0,
        unique_clients: uniqueClientCount,
        repeat_clients: repeatClientCount,
        retention_rate: retentionRate
      };
    }).sort((a, b) => b.total_revenue - a.total_revenue);

    // AI analysis for coaching insights
    const analysisPrompt = `Analyze these salon stylist performance metrics and provide coaching insights.

Stylist Performance:
${JSON.stringify(stylistPerformance, null, 2)}

Analyze:
1. Top performers by revenue, bookings, and retention
2. Stylists who need support (low completion rate, low retention)
3. Specific, actionable coaching recommendations
4. Patterns that indicate strengths or improvement areas

Be specific and actionable.`;

    const insights = await base44.integrations.Core.InvokeLLM({
      prompt: analysisPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          top_performers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                stylist: { type: "string" },
                strength: { type: "string" },
                metric: { type: "string" }
              }
            }
          },
          needs_support: {
            type: "array",
            items: {
              type: "object",
              properties: {
                stylist: { type: "string" },
                issue: { type: "string" },
                recommendation: { type: "string" }
              }
            }
          },
          team_insights: {
            type: "array",
            items: {
              type: "object",
              properties: {
                observation: { type: "string" },
                action: { type: "string" }
              }
            }
          }
        }
      }
    });

    return Response.json({
      success: true,
      analysis_date: new Date().toISOString(),
      stylists: stylistPerformance,
      insights: insights,
      summary: {
        total_stylists: stylistPerformance.length,
        total_bookings: stylistPerformance.reduce((sum, s) => sum + s.total_bookings, 0),
        total_revenue: stylistPerformance.reduce((sum, s) => sum + s.total_revenue, 0).toFixed(2),
        avg_retention_rate: (
          stylistPerformance.reduce((sum, s) => sum + parseFloat(s.retention_rate), 0) / 
          stylistPerformance.length
        ).toFixed(1)
      }
    });

  } catch (error) {
    console.error('Analyze stylist performance error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});