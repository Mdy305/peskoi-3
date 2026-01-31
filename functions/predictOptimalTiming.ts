import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { segment_criteria, campaign_type } = await req.json();

    // Get historical data
    const [bookingsRes, outreachRes, campaignsRes] = await Promise.all([
      base44.functions.invoke('squareGetBookings', {}),
      base44.asServiceRole.entities.OutreachAttempt.list(),
      base44.asServiceRole.entities.BookingCampaign.list()
    ]);

    const bookings = bookingsRes.data?.bookings || [];
    const outreachAttempts = outreachRes || [];
    const campaigns = campaignsRes || [];

    // Analyze booking patterns
    const bookingsByDay = {};
    const bookingsByHour = {};
    const bookingsByDayHour = {};
    
    bookings.forEach(b => {
      const date = new Date(b.start_at);
      const day = date.toLocaleDateString('en-US', { weekday: 'long' });
      const hour = date.getHours();
      const dayHour = `${day}-${hour}`;
      
      bookingsByDay[day] = (bookingsByDay[day] || 0) + 1;
      bookingsByHour[hour] = (bookingsByHour[hour] || 0) + 1;
      bookingsByDayHour[dayHour] = (bookingsByDayHour[dayHour] || 0) + 1;
    });

    // Analyze outreach success rates by timing
    const outreachByDayHour = {};
    const outreachSuccessRate = {};
    
    outreachAttempts.forEach(o => {
      if (!o.send_time) return;
      
      const date = new Date(o.send_time);
      const day = date.toLocaleDateString('en-US', { weekday: 'long' });
      const hour = date.getHours();
      const dayHour = `${day}-${hour}`;
      
      if (!outreachByDayHour[dayHour]) {
        outreachByDayHour[dayHour] = { total: 0, responded: 0, booked: 0 };
      }
      
      outreachByDayHour[dayHour].total++;
      if (o.response_status === 'responded' || o.response_status === 'booked') {
        outreachByDayHour[dayHour].responded++;
      }
      if (o.response_status === 'booked') {
        outreachByDayHour[dayHour].booked++;
      }
    });

    // Calculate success rates
    Object.keys(outreachByDayHour).forEach(dayHour => {
      const data = outreachByDayHour[dayHour];
      outreachSuccessRate[dayHour] = {
        response_rate: data.total > 0 ? (data.responded / data.total) * 100 : 0,
        conversion_rate: data.total > 0 ? (data.booked / data.total) * 100 : 0
      };
    });

    // Campaign type specific performance
    const campaignPerformance = {};
    campaigns.forEach(c => {
      if (!campaignPerformance[c.campaign_type]) {
        campaignPerformance[c.campaign_type] = {
          total_sent: 0,
          total_bookings: 0,
          avg_conversion: 0
        };
      }
      campaignPerformance[c.campaign_type].total_sent += c.sent_count || 0;
      campaignPerformance[c.campaign_type].total_bookings += c.booking_count || 0;
    });

    Object.keys(campaignPerformance).forEach(type => {
      const perf = campaignPerformance[type];
      perf.avg_conversion = perf.total_sent > 0 
        ? (perf.total_bookings / perf.total_sent) * 100 
        : 0;
    });

    // Advanced AI prediction
    const prediction = await base44.integrations.Core.InvokeLLM({
      prompt: `You are a predictive marketing AI optimizing campaign timing for maximum response.

CAMPAIGN: ${campaign_type}
TARGET SEGMENT: ${JSON.stringify(segment_criteria)}

BOOKING PATTERNS:
Days: ${JSON.stringify(bookingsByDay)}
Hours: ${JSON.stringify(bookingsByHour)}

OUTREACH SUCCESS RATES BY TIME:
${JSON.stringify(outreachSuccessRate)}

CAMPAIGN TYPE PERFORMANCE:
${JSON.stringify(campaignPerformance)}

ANALYZE:
1. When do clients in this segment typically book? (booking patterns)
2. When do outreach messages get best response? (historical data)
3. What timing worked best for similar campaigns? (campaign performance)
4. What's the optimal channel for this campaign type and timing?

PSYCHOLOGY:
- Retention: Send when they're thinking about rebooking (weekday mornings)
- Special offer: Send early week when they're planning (Monday/Tuesday)
- New service: Send when they have time to research (evenings/weekends)
- VIP: Send during low-pressure times (Wednesday/Thursday mornings)

Consider:
- Work schedules (avoid 9am-5pm for working professionals)
- Planning behavior (early week vs weekend)
- Competition for attention (avoid Monday morning crush)
- Response windows (SMS: 2-4 hours, Email: same day)

Provide:
- recommended_day: Specific weekday
- recommended_hour: Specific hour (8-20 range)
- recommended_channel: sms, email, or whatsapp
- timing_rationale: Why this timing based on data
- engagement_score: Confidence (0-100)
- alternative_timing: Backup day/hour if primary doesn't work
- send_window: How long this time slot is optimal (hours)`,
      response_json_schema: {
        type: "object",
        properties: {
          recommended_day: { type: "string" },
          recommended_hour: { type: "number" },
          recommended_channel: { type: "string" },
          timing_rationale: { type: "string" },
          engagement_score: { type: "number" },
          alternative_timing: {
            type: "object",
            properties: {
              day: { type: "string" },
              hour: { type: "number" }
            }
          },
          send_window: { type: "number" },
          message_optimization: { type: "string" }
        }
      }
    });

    // Calculate next send time
    const now = new Date();
    const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const targetDay = daysOfWeek.indexOf(prediction.recommended_day);
    const currentDay = now.getDay();
    
    let daysUntilTarget = targetDay - currentDay;
    if (daysUntilTarget <= 0) daysUntilTarget += 7;
    
    const nextSendDate = new Date(now);
    nextSendDate.setDate(now.getDate() + daysUntilTarget);
    nextSendDate.setHours(prediction.recommended_hour, 0, 0, 0);

    // Calculate alternative
    const altDay = daysOfWeek.indexOf(prediction.alternative_timing?.day || prediction.recommended_day);
    let daysUntilAlt = altDay - currentDay;
    if (daysUntilAlt <= 0) daysUntilAlt += 7;
    
    const altSendDate = new Date(now);
    altSendDate.setDate(now.getDate() + daysUntilAlt);
    altSendDate.setHours(prediction.alternative_timing?.hour || prediction.recommended_hour, 0, 0, 0);

    return Response.json({
      success: true,
      prediction: {
        ...prediction,
        next_send_time: nextSendDate.toISOString(),
        next_send_friendly: nextSendDate.toLocaleString('en-US', {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          hour12: true
        }),
        alternative_send_time: altSendDate.toISOString(),
        data_confidence: outreachAttempts.length > 10 ? 'high' : 'medium'
      }
    });

  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
});