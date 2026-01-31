import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { 
      interaction_type, 
      client_phone, 
      client_email,
      message,
      intent,
      outcome,
      booking_id 
    } = await req.json();

    // Create event log in Appointment entity with special marker
    const event = await base44.asServiceRole.entities.Appointment.create({
      client_name: 'GUEST_INTERACTION',
      appointment_date: new Date().toISOString().split('T')[0],
      appointment_time: new Date().toISOString().split('T')[1].substring(0, 5),
      services: [interaction_type],
      status: 'completed',
      notes: message,
      client_phone: client_phone || '',
      client_email: client_email || '',
      square_booking_id: booking_id || null,
      created_by: user.email
    });

    return Response.json({
      success: true,
      event_id: event.id
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});