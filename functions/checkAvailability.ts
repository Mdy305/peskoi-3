import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { service_id, date, stylist_id } = await req.json();

    if (!service_id || !date) {
      return Response.json({ error: 'service_id and date required' }, { status: 400 });
    }

    // Get LIVE availability from Square
    const availabilityRes = await base44.functions.invoke('squareGetAvailability', {
      service_id,
      date,
      team_member_id: stylist_id
    });

    if (!availabilityRes.data?.success) {
      return Response.json({ 
        available: false, 
        message: 'No availability found for this date' 
      });
    }

    const slots = availabilityRes.data.slots || [];

    return Response.json({
      available: slots.length > 0,
      slots: slots.map(slot => ({
        start_time: new Date(slot.start_at).toLocaleTimeString('en-US', { 
          hour: 'numeric', 
          minute: '2-digit', 
          hour12: true 
        }),
        start_at: slot.start_at,
        team_member_id: slot.team_member_id
      }))
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});