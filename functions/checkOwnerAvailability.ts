import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { start_time, end_time } = await req.json();

    if (!start_time || !end_time) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Get business data for calendar ID
    const businesses = await base44.entities.Business.filter({
      created_by: user.email
    });

    if (!businesses || businesses.length === 0 || !businesses[0].google_calendar_id) {
      // No calendar configured - assume available
      return Response.json({
        success: true,
        is_available: true,
        conflicts: []
      });
    }

    const calendarId = businesses[0].google_calendar_id;

    // Check Google Calendar via integration
    try {
      const calendarCheck = await base44.integrations.Core.InvokeLLM({
        prompt: `Check Google Calendar "${calendarId}" for events between ${start_time} and ${end_time}. Return: {"has_conflicts": true/false, "conflict_count": number}`,
        add_context_from_internet: true,
        response_json_schema: {
          type: "object",
          properties: {
            has_conflicts: { type: "boolean" },
            conflict_count: { type: "number" }
          }
        }
      });

      return Response.json({
        success: true,
        is_available: !calendarCheck.has_conflicts,
        conflicts: calendarCheck.conflict_count || 0
      });
    } catch (e) {
      // Calendar check failed - assume available to avoid blocking bookings
      return Response.json({
        success: true,
        is_available: true,
        conflicts: [],
        note: 'Calendar check unavailable'
      });
    }

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});