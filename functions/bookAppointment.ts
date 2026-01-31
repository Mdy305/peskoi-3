import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { client_id, service_id, datetime, team_member_id, notes } = await req.json();

    if (!client_id || !service_id || !datetime) {
      return Response.json({ 
        error: 'client_id, service_id, and datetime required' 
      }, { status: 400 });
    }

    // Create booking in Square
    const bookingRes = await base44.functions.invoke('squareCreateBooking', {
      customer_id: client_id,
      service_id,
      start_at: datetime,
      team_member_id,
      customer_note: notes
    });

    if (!bookingRes.data?.success) {
      return Response.json({ 
        success: false,
        error: bookingRes.data?.error || 'Booking failed'
      });
    }

    const booking = bookingRes.data.booking;

    // Send SMS confirmation
    const servicesRes = await base44.functions.invoke('squareGetServices', {});
    const service = servicesRes.data?.services?.find(s => s.id === service_id);
    const serviceName = service?.name || 'your appointment';

    await base44.functions.invoke('sendSMS', {
      client_id,
      message: `Your ${serviceName} is confirmed for ${new Date(datetime).toLocaleDateString()} at ${new Date(datetime).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}. We look forward to seeing you at Maison Mi Amore.`
    });

    return Response.json({
      success: true,
      booking_id: booking.id,
      confirmation: {
        service: serviceName,
        date: new Date(datetime).toLocaleDateString(),
        time: new Date(datetime).toLocaleTimeString('en-US', { 
          hour: 'numeric', 
          minute: '2-digit', 
          hour12: true 
        })
      }
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});