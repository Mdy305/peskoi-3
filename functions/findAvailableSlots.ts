import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { service, stylist, preferred_date, preferred_time, duration_minutes } = await req.json();

    // Get business settings
    const businesses = await base44.asServiceRole.entities.Business.list();
    const business = businesses[0] || {};
    const bufferMinutes = business.booking_buffer_minutes || 15;

    // Get existing appointments for the next 14 days
    const today = new Date();
    const twoWeeksLater = new Date(today.getTime() + (14 * 24 * 60 * 60 * 1000));
    
    const appointments = await base44.asServiceRole.entities.Appointment.filter({
      appointment_date: { $gte: today.toISOString().split('T')[0] }
    });

    // Build stylist schedules
    const stylistSchedules = {};
    appointments.forEach(apt => {
      if (apt.status === 'cancelled' || apt.status === 'no-show') return;
      
      const key = `${apt.stylist}_${apt.appointment_date}`;
      if (!stylistSchedules[key]) {
        stylistSchedules[key] = [];
      }
      
      stylistSchedules[key].push({
        time: apt.appointment_time,
        duration: apt.duration_minutes
      });
    });

    // Generate available slots
    const slots = [];
    const requestedDuration = duration_minutes || 60;
    
    // Time slots (9 AM to 7 PM)
    const timeSlots = [];
    for (let hour = 9; hour < 19; hour++) {
      timeSlots.push(`${hour}:00 AM`);
      timeSlots.push(`${hour}:30 AM`);
    }
    // Convert to 12-hour format properly
    const formattedSlots = [
      "9:00 AM", "9:30 AM", "10:00 AM", "10:30 AM", "11:00 AM", "11:30 AM",
      "12:00 PM", "12:30 PM", "1:00 PM", "1:30 PM", "2:00 PM", "2:30 PM",
      "3:00 PM", "3:30 PM", "4:00 PM", "4:30 PM", "5:00 PM", "5:30 PM",
      "6:00 PM", "6:30 PM"
    ];

    // Check next 14 days
    for (let i = 0; i < 14; i++) {
      const checkDate = new Date(today.getTime() + (i * 24 * 60 * 60 * 1000));
      const dateStr = checkDate.toISOString().split('T')[0];
      const dayName = checkDate.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
      
      // Check business hours
      const businessHours = business.business_hours?.[dayName];
      if (!businessHours || !businessHours.open) continue;

      // If stylist specified, only check that stylist
      const stylistsToCheck = stylist ? [stylist] : ['Any Stylist'];

      for (const checkStylist of stylistsToCheck) {
        const scheduleKey = `${checkStylist}_${dateStr}`;
        const existingBookings = stylistSchedules[scheduleKey] || [];

        for (const timeSlot of formattedSlots) {
          // Check if slot is available
          const isAvailable = !existingBookings.some(booking => {
            return booking.time === timeSlot;
          });

          if (isAvailable) {
            // Calculate match score for AI ranking
            let score = 100;
            
            // Prefer requested date
            if (preferred_date && dateStr === preferred_date) {
              score += 50;
            }
            
            // Prefer requested time
            if (preferred_time && timeSlot.includes(preferred_time)) {
              score += 30;
            }
            
            // Prefer near-term dates
            score -= i * 2;

            slots.push({
              date: dateStr,
              time: timeSlot,
              stylist: checkStylist,
              score: score,
              day_name: checkDate.toLocaleDateString('en-US', { weekday: 'long' }),
              formatted_date: checkDate.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
            });
          }
        }
      }
    }

    // Sort by score and return top results
    slots.sort((a, b) => b.score - a.score);

    return Response.json({
      available_slots: slots.slice(0, 20),
      total_available: slots.length
    });

  } catch (error) {
    console.error('Find available slots error:', error);
    return Response.json(
      { error: error.message || 'Failed to find available slots' },
      { status: 500 }
    );
  }
});