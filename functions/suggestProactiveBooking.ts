import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { client_phone, client_email } = await req.json();

    if (!client_phone && !client_email) {
      return Response.json({ error: 'Client identifier required' }, { status: 400 });
    }

    // Get client booking history
    const bookingsRes = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsRes.data?.bookings || [];

    // Filter client's bookings
    const clientBookings = bookings.filter(b => {
      const matchesPhone = client_phone && b.customer_phone === client_phone;
      const matchesEmail = client_email && b.customer_email === client_email;
      return matchesPhone || matchesEmail;
    });

    if (clientBookings.length === 0) {
      return Response.json({
        suggestion: null,
        reason: 'No booking history found'
      });
    }

    // Sort by date
    const sortedBookings = clientBookings
      .filter(b => b.status === 'COMPLETED')
      .sort((a, b) => new Date(b.start_at) - new Date(a.start_at));

    if (sortedBookings.length === 0) {
      return Response.json({
        suggestion: null,
        reason: 'No completed bookings'
      });
    }

    // Analyze patterns
    const lastBooking = sortedBookings[0];
    const daysSinceLastVisit = Math.floor(
      (Date.now() - new Date(lastBooking.start_at).getTime()) / (1000 * 60 * 60 * 24)
    );

    // Extract services
    const services = sortedBookings.map(b => 
      b.appointment_segments?.[0]?.service_variation_version?.name
    ).filter(Boolean);

    const serviceFrequency = {};
    services.forEach(s => {
      serviceFrequency[s] = (serviceFrequency[s] || 0) + 1;
    });

    const mostFrequentService = Object.entries(serviceFrequency)
      .sort((a, b) => b[1] - a[1])[0]?.[0];

    // Calculate average booking interval
    const intervals = [];
    for (let i = 1; i < sortedBookings.length; i++) {
      const interval = Math.floor(
        (new Date(sortedBookings[i-1].start_at) - new Date(sortedBookings[i].start_at)) / (1000 * 60 * 60 * 24)
      );
      intervals.push(interval);
    }

    const avgInterval = intervals.length > 0
      ? intervals.reduce((a, b) => a + b, 0) / intervals.length
      : 0;

    // AI analysis for prediction
    const aiAnalysis = await base44.integrations.Core.InvokeLLM({
      prompt: `You are a luxury salon AI that predicts when clients should book their next appointment.

Client History:
- Last visit: ${daysSinceLastVisit} days ago
- Last service: ${lastBooking.appointment_segments?.[0]?.service_variation_version?.name}
- Most frequent service: ${mostFrequentService}
- Average booking interval: ${Math.round(avgInterval)} days
- Total visits: ${sortedBookings.length}
- Services history: ${JSON.stringify(services)}

Based on this data, determine:
1. Should we proactively suggest a booking? (yes/no)
2. What service should we recommend?
3. When should they book? (suggested timeframe in days)
4. What's a natural, non-pushy message to send?

Consider:
- Color services typically need refresh every 6-8 weeks
- Haircuts typically every 4-6 weeks
- Treatments every 8-12 weeks
- If they're overdue (past avg interval + 20%), suggest booking
- If they're on schedule, no suggestion needed yet
- Message should feel personal, not automated

Return JSON:`,
      response_json_schema: {
        type: "object",
        properties: {
          should_suggest: { type: "boolean" },
          recommended_service: { type: "string" },
          suggested_timeframe_days: { type: "number" },
          message: { type: "string" },
          reasoning: { type: "string" },
          urgency: { 
            type: "string",
            enum: ["low", "medium", "high"]
          }
        }
      }
    });

    if (!aiAnalysis.should_suggest) {
      return Response.json({
        suggestion: null,
        reason: aiAnalysis.reasoning
      });
    }

    // Get availability for suggested service
    const servicesRes = await base44.functions.invoke('squareGetServices', {});
    const allServices = servicesRes.data?.services || [];
    
    const matchedService = allServices.find(s =>
      s.name.toLowerCase().includes(aiAnalysis.recommended_service.toLowerCase())
    );

    let availableSlots = [];
    if (matchedService) {
      const startDate = new Date(Date.now() + aiAnalysis.suggested_timeframe_days * 24 * 60 * 60 * 1000)
        .toISOString().split('T')[0];
      const endDate = new Date(Date.now() + (aiAnalysis.suggested_timeframe_days + 7) * 24 * 60 * 60 * 1000)
        .toISOString().split('T')[0];

      const availRes = await base44.functions.invoke('squareGetAvailability', {
        service_duration_minutes: matchedService.variations[0]?.duration_minutes || 60,
        start_date: startDate,
        end_date: endDate
      });

      availableSlots = (availRes.data?.availabilities || []).slice(0, 3).map(slot => {
        const date = new Date(slot.start_at);
        return {
          date: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
          time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
          start_at: slot.start_at
        };
      });
    }

    return Response.json({
      suggestion: {
        service: aiAnalysis.recommended_service,
        message: aiAnalysis.message,
        urgency: aiAnalysis.urgency,
        reasoning: aiAnalysis.reasoning,
        available_slots: availableSlots,
        days_since_last_visit: daysSinceLastVisit,
        avg_interval: Math.round(avgInterval)
      }
    });

  } catch (error) {
    console.error('Proactive booking suggestion error:', error);
    return Response.json(
      { error: error.message || 'Failed to generate suggestion' },
      { status: 500 }
    );
  }
});