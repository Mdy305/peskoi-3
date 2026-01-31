import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { 
      requested_time,
      service_duration_minutes,
      team_member_id,
      search_window_hours = 48
    } = await req.json();

    if (!requested_time || !service_duration_minutes) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const requestedDate = new Date(requested_time);
    const searchStart = new Date(requestedDate.getTime() - (search_window_hours * 60 * 60 * 1000 / 2));
    const searchEnd = new Date(requestedDate.getTime() + (search_window_hours * 60 * 60 * 1000 / 2));

    // Get availability for the search window
    const availabilityCheck = await base44.functions.invoke('squareGetAvailability', {
      service_duration_minutes: service_duration_minutes,
      start_date: searchStart.toISOString().split('T')[0],
      end_date: searchEnd.toISOString().split('T')[0],
      team_member_id: team_member_id
    });

    const availableSlots = availabilityCheck.data?.availabilities || [];

    // Calculate proximity to requested time
    const slotsWithDistance = availableSlots.map(slot => {
      const slotTime = new Date(slot.start_at);
      const minutesDiff = Math.abs((slotTime - requestedDate) / (1000 * 60));
      const hoursDiff = minutesDiff / 60;
      
      return {
        start_at: slot.start_at,
        minutes_from_requested: minutesDiff,
        hours_from_requested: hoursDiff,
        is_before: slotTime < requestedDate,
        formatted_date: slotTime.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
        formatted_time: slotTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
        date: slotTime.toISOString().split('T')[0],
        time: slotTime.toTimeString().split(' ')[0].substring(0, 5)
      };
    });

    // Sort by proximity
    const sortedSlots = slotsWithDistance.sort((a, b) => 
      a.minutes_from_requested - b.minutes_from_requested
    );

    // Get best alternatives (2 before, 2 after if possible)
    const beforeSlots = sortedSlots.filter(s => s.is_before).slice(0, 2);
    const afterSlots = sortedSlots.filter(s => !s.is_before).slice(0, 2);
    const nearest = [...beforeSlots, ...afterSlots].sort((a, b) => 
      a.minutes_from_requested - b.minutes_from_requested
    ).slice(0, 3);

    return Response.json({
      success: true,
      requested_time: requested_time,
      nearest_slots: nearest,
      total_available: sortedSlots.length
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});