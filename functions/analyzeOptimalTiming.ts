import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { client_id, client_phone, client_email } = await req.json();

    // Get all Square bookings for this client
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const allBookings = bookingsResponse.data?.bookings || [];

    const clientBookings = allBookings.filter(b => 
      b.customer_id === client_id ||
      (client_phone && b.customer_phone === client_phone) ||
      (client_email && b.customer_email === client_email)
    );

    // Get complete outreach history for this client
    const outreach = await base44.entities.OutreachAttempt.filter({
      $or: [
        { client_phone: client_phone },
        { client_email: client_email }
      ]
    });

    // Get product recommendations history
    const productRecs = await base44.entities.ProductRecommendation.filter({
      $or: [
        { client_phone: client_phone },
        { client_email: client_email }
      ]
    });

    // Get review requests history
    const reviewReqs = await base44.entities.ReviewRequest.filter({
      $or: [
        { client_phone: client_phone },
        { client_email: client_email }
      ]
    });

    // New clients - use global success patterns
    if (clientBookings.length === 0) {
      const allOutreach = await base44.entities.OutreachAttempt.filter({
        response_status: ['responded', 'booked']
      });

      if (allOutreach.length > 10) {
        // Learn from successful outreach across all clients
        const successTimes = allOutreach.map(o => {
          const sendDate = new Date(o.created_date);
          return {
            hour: sendDate.getHours(),
            day: sendDate.getDay()
          };
        });

        const hourCounts = {};
        successTimes.forEach(t => {
          hourCounts[t.hour] = (hourCounts[t.hour] || 0) + 1;
        });

        const bestHour = Object.keys(hourCounts).reduce((a, b) => 
          hourCounts[a] > hourCounts[b] ? a : b
        );

        return Response.json({
          optimal_send_time: `${bestHour.padStart(2, '0')}:00`,
          optimal_day: 2,
          confidence: 'medium',
          reasoning: 'New client - using successful patterns from similar clients'
        });
      }

      return Response.json({
        optimal_send_time: '10:00',
        optimal_day: 2,
        confidence: 'low',
        reasoning: 'New client - defaulting to mid-morning Tuesday'
      });
    }

    // INDIVIDUAL CLIENT ANALYSIS
    
    // 1. Booking creation patterns (when they book, not when service is)
    const bookingCreationTimes = clientBookings.map(b => {
      const createdDate = new Date(b.created_at);
      return {
        hour: createdDate.getHours(),
        day: createdDate.getDay(),
        dayOfMonth: createdDate.getDate()
      };
    });

    // 2. Booking service times (when they prefer appointments)
    const bookingServiceTimes = clientBookings.map(b => {
      const serviceDate = new Date(b.start_at);
      return {
        hour: serviceDate.getHours(),
        day: serviceDate.getDay()
      };
    });

    // 3. Communication response patterns
    const allCommunications = [...outreach, ...productRecs, ...reviewReqs];
    const responseTimes = allCommunications
      .filter(c => c.response_date)
      .map(c => {
        const sentDate = new Date(c.created_date || c.sent_date || c.send_time);
        const respDate = new Date(c.response_date);
        return {
          send_hour: sentDate.getHours(),
          send_day: sentDate.getDay(),
          response_hour: respDate.getHours(),
          response_delay_hours: (respDate - sentDate) / (1000 * 60 * 60),
          engaged: c.response_status === 'responded' || c.response_status === 'booked' || c.status === 'completed'
        };
      });

    // 4. Calculate engagement rate by hour
    const engagementByHour = {};
    responseTimes.forEach(rt => {
      if (!engagementByHour[rt.send_hour]) {
        engagementByHour[rt.send_hour] = { sent: 0, engaged: 0 };
      }
      engagementByHour[rt.send_hour].sent++;
      if (rt.engaged) {
        engagementByHour[rt.send_hour].engaged++;
      }
    });

    // 5. Find patterns in successful vs unsuccessful outreach
    const successfulOutreach = outreach.filter(o => 
      o.response_status === 'responded' || o.response_status === 'booked'
    );
    const failedOutreach = outreach.filter(o => 
      o.response_status === 'ignored' || o.response_status === 'declined'
    );

    // Advanced AI analysis with feedback loop data
    const analysisPrompt = `You are analyzing individual client communication patterns to predict optimal message timing.

CLIENT PROFILE:
- Total bookings: ${clientBookings.length}
- Total communications: ${allCommunications.length}
- Response rate: ${(responseTimes.filter(r => r.engaged).length / Math.max(responseTimes.length, 1) * 100).toFixed(1)}%

BOOKING CREATION PATTERNS (when they book):
${JSON.stringify(bookingCreationTimes, null, 2)}

PREFERRED APPOINTMENT TIMES:
${JSON.stringify(bookingServiceTimes, null, 2)}

COMMUNICATION HISTORY:
${JSON.stringify(responseTimes, null, 2)}

ENGAGEMENT BY HOUR:
${JSON.stringify(engagementByHour, null, 2)}

SUCCESSFUL OUTREACH TIMING:
${JSON.stringify(successfulOutreach.map(o => ({
  hour: new Date(o.created_date).getHours(),
  day: new Date(o.created_date).getDay()
})), null, 2)}

FAILED OUTREACH TIMING:
${JSON.stringify(failedOutreach.map(o => ({
  hour: new Date(o.created_date).getHours(),
  day: new Date(o.created_date).getDay()
})), null, 2)}

TASK:
Determine the single best time to send this client a message based on:
1. When they historically engage (book, respond, click)
2. When past messages succeeded vs failed
3. Their appointment scheduling patterns
4. Response delay patterns

Return ONLY valid JSON:
{
  "optimal_hour": 14,
  "optimal_day": 2,
  "confidence": "high",
  "reasoning": "Client books Tuesday afternoons, responds within 2 hours to 2pm messages",
  "backup_hour": 10,
  "avoid_hours": [7, 8, 21, 22]
}`;

    const timing = await base44.integrations.Core.InvokeLLM({
      prompt: analysisPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          optimal_hour: { type: "number" },
          optimal_day: { type: "number" },
          confidence: { type: "string" },
          reasoning: { type: "string" },
          backup_hour: { type: "number" },
          avoid_hours: { type: "array", items: { type: "number" } }
        }
      }
    });

    return Response.json({
      optimal_send_time: `${timing.optimal_hour.toString().padStart(2, '0')}:00`,
      backup_send_time: `${timing.backup_hour.toString().padStart(2, '0')}:00`,
      optimal_day: timing.optimal_day,
      avoid_hours: timing.avoid_hours || [],
      confidence: timing.confidence,
      reasoning: timing.reasoning,
      data_points_analyzed: {
        bookings: clientBookings.length,
        communications: allCommunications.length,
        responses: responseTimes.length
      }
    });

  } catch (error) {
    console.error('Analyze optimal timing error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});