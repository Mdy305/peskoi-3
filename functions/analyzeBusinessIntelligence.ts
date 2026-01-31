import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fetch all appointments
    const appointments = await base44.asServiceRole.entities.Appointment.list('-appointment_date');

    // Build analysis data
    const hourlyBookings = {};
    const dayOfWeekBookings = {};
    const serviceFrequency = {};
    const stylistMetrics = {};
    const monthlyRevenue = {};

    appointments.forEach(apt => {
      // Extract hour from time
      const timeMatch = apt.appointment_time?.match(/(\d+):(\d+)/);
      if (timeMatch) {
        const hour = parseInt(timeMatch[1]);
        const period = apt.appointment_time.includes('PM') && hour !== 12 ? hour + 12 : hour;
        hourlyBookings[period] = (hourlyBookings[period] || 0) + 1;
      }

      // Day of week
      if (apt.appointment_date) {
        const date = new Date(apt.appointment_date);
        const day = date.toLocaleDateString('en-US', { weekday: 'long' });
        dayOfWeekBookings[day] = (dayOfWeekBookings[day] || 0) + 1;

        // Monthly revenue
        const month = date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        if (apt.price_estimate) {
          monthlyRevenue[month] = (monthlyRevenue[month] || 0) + apt.price_estimate;
        }
      }

      // Service popularity
      apt.services?.forEach(service => {
        if (!serviceFrequency[service]) {
          serviceFrequency[service] = { count: 0, revenue: 0 };
        }
        serviceFrequency[service].count++;
        if (apt.price_estimate) {
          serviceFrequency[service].revenue += apt.price_estimate;
        }
      });

      // Stylist metrics
      if (apt.stylist) {
        if (!stylistMetrics[apt.stylist]) {
          stylistMetrics[apt.stylist] = {
            bookings: 0,
            revenue: 0,
            completed: 0,
            cancelled: 0,
            noShow: 0
          };
        }
        stylistMetrics[apt.stylist].bookings++;
        if (apt.price_estimate) {
          stylistMetrics[apt.stylist].revenue += apt.price_estimate;
        }
        if (apt.status === 'completed') stylistMetrics[apt.stylist].completed++;
        if (apt.status === 'cancelled') stylistMetrics[apt.stylist].cancelled++;
        if (apt.status === 'no-show') stylistMetrics[apt.stylist].noShow++;
      }
    });

    // AI Analysis
    const prompt = `You are an elite business intelligence analyst for a luxury salon.

Analyze this booking data and provide strategic insights:

BOOKING PATTERNS:
- Hourly distribution: ${JSON.stringify(hourlyBookings)}
- Day of week: ${JSON.stringify(dayOfWeekBookings)}

SERVICE PERFORMANCE:
${JSON.stringify(serviceFrequency, null, 2)}

STYLIST METRICS:
${JSON.stringify(stylistMetrics, null, 2)}

REVENUE BY MONTH:
${JSON.stringify(monthlyRevenue, null, 2)}

Provide actionable intelligence on:
1. Peak booking times (identify optimal staffing hours)
2. Service trends (what's growing, what's declining)
3. Stylist performance (top performers, areas for improvement)
4. Revenue gaps (untapped opportunities, underutilized time slots)
5. Strategic recommendations (new services, pricing adjustments, marketing focus)

Return ONLY valid JSON (no markdown):
{
  "peakTimes": {
    "mostPopular": "time range",
    "leastPopular": "time range",
    "recommendation": "staffing advice"
  },
  "serviceTrends": [
    {
      "service": "service name",
      "trend": "growing/stable/declining",
      "insight": "strategic insight"
    }
  ],
  "stylistInsights": [
    {
      "stylist": "name",
      "performance": "excellent/good/needs attention",
      "strength": "what they excel at",
      "recommendation": "how to optimize"
    }
  ],
  "revenueGaps": [
    {
      "gap": "description",
      "opportunity": "revenue potential",
      "action": "what to do"
    }
  ],
  "strategicRecommendations": [
    {
      "category": "staffing/services/marketing/pricing",
      "recommendation": "detailed recommendation",
      "expectedImpact": "impact description"
    }
  ]
}`;

    const analysis = await base44.integrations.Core.InvokeLLM({
      prompt: prompt,
      response_json_schema: {
        type: "object",
        properties: {
          peakTimes: {
            type: "object",
            properties: {
              mostPopular: { type: "string" },
              leastPopular: { type: "string" },
              recommendation: { type: "string" }
            }
          },
          serviceTrends: {
            type: "array",
            items: {
              type: "object",
              properties: {
                service: { type: "string" },
                trend: { type: "string" },
                insight: { type: "string" }
              }
            }
          },
          stylistInsights: {
            type: "array",
            items: {
              type: "object",
              properties: {
                stylist: { type: "string" },
                performance: { type: "string" },
                strength: { type: "string" },
                recommendation: { type: "string" }
              }
            }
          },
          revenueGaps: {
            type: "array",
            items: {
              type: "object",
              properties: {
                gap: { type: "string" },
                opportunity: { type: "string" },
                action: { type: "string" }
              }
            }
          },
          strategicRecommendations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                category: { type: "string" },
                recommendation: { type: "string" },
                expectedImpact: { type: "string" }
              }
            }
          }
        }
      }
    });

    return Response.json({
      analysis,
      rawData: {
        hourlyBookings,
        dayOfWeekBookings,
        serviceFrequency,
        stylistMetrics,
        monthlyRevenue
      }
    });

  } catch (error) {
    console.error('Business intelligence analysis error:', error);
    return Response.json(
      { error: error.message || 'Failed to analyze data' },
      { status: 500 }
    );
  }
});