import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Check Square connection first
    const squareToken = Deno.env.get('SQUARE_ACCESS_TOKEN');
    const squareLocationId = Deno.env.get('SQUARE_LOCATION_ID');

    if (!squareToken || !squareLocationId) {
      return Response.json({
        success: false,
        error: 'SYSTEM BLOCKED — Square not connected',
        message: 'Cannot create bookings without Square connection'
      }, { status: 503 });
    }

    const requestData = await req.json();
    const { 
      client_name, 
      client_phone, 
      client_email,
      service_description,
      preferred_stylist,
      preferred_date,
      preferred_time,
      notes 
    } = requestData;

    if (!client_name || !service_description) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Get services from Square
    const servicesResponse = await base44.functions.invoke('squareGetServices', {});
    if (!servicesResponse.data?.services) {
      return Response.json({
        success: false,
        error: 'Failed to fetch services from Square'
      }, { status: 500 });
    }

    const squareServices = servicesResponse.data.services;

    // AI: Map service description to Square services
    const serviceMatches = squareServices.filter(service => 
      service.name.toLowerCase().includes(service_description.toLowerCase()) ||
      service_description.toLowerCase().includes(service.name.toLowerCase())
    );

    let aiServiceAnalysis;
    
    if (serviceMatches.length === 1 && serviceMatches[0].variations?.length === 1) {
      // Exact match - no ambiguity
      aiServiceAnalysis = {
        service_variation_id: serviceMatches[0].variations[0].id,
        service_name: serviceMatches[0].name,
        special_requirements: null
      };
    } else if (serviceMatches.length > 1 || (serviceMatches.length === 1 && serviceMatches[0].variations?.length > 1)) {
      // Ambiguity detected - ask ONE clarifying question with quick-reply format
      const options = serviceMatches.flatMap(s => 
        s.variations?.map(v => ({
          id: v.id,
          label: `${s.name}${v.name ? ` - ${v.name}` : ''}`,
          duration: v.duration_minutes,
          price: v.price_money?.amount ? `$${(v.price_money.amount / 100).toFixed(0)}` : null
        })) || []
      ).slice(0, 4);

      return Response.json({
        success: false,
        requires_clarification: true,
        question: 'Which service?',
        quick_replies: options.map(opt => ({
          text: opt.price ? `${opt.label} (${opt.price})` : opt.label,
          value: opt.id
        }))
      }, { status: 400 });
    } else {
      // Use AI for fuzzy matching
      const prompt = `You are a booking assistant analyzing a service request.

Service Request: "${service_description}"

Available Services from Square:
${JSON.stringify(squareServices, null, 2)}

Determine:
1. Which Square service variation ID matches best
2. Any special requirements

Return ONLY valid JSON:
{
  "service_variation_id": "SQUARE_VARIATION_ID",
  "service_name": "Service Name",
  "special_requirements": "any special notes or null"
}`;

      aiServiceAnalysis = await base44.integrations.Core.InvokeLLM({
        prompt: prompt,
        response_json_schema: {
          type: "object",
          properties: {
            service_variation_id: { type: "string" },
            service_name: { type: "string" },
            special_requirements: { type: "string" }
          }
        }
      });
    }

    // Get team members from Square
    const teamResponse = await base44.functions.invoke('squareGetTeamMembers', {});
    const teamMembers = teamResponse.data?.team_members || [];

    // Find matching team member
    let teamMemberId = null;
    let preferredTeamMember = null;
    
    if (preferred_stylist && teamMembers.length > 0) {
      const match = teamMembers.find(tm => 
        tm.name.toLowerCase().includes(preferred_stylist.toLowerCase())
      );
      if (match) {
        teamMemberId = match.id;
        preferredTeamMember = match;
      }
    }
    
    // Default to first team member if not specified
    if (!teamMemberId && teamMembers.length > 0) {
      teamMemberId = teamMembers[0].id;
    }

    // Parse preferred date/time or use near future
    let startAt;
    if (preferred_date && preferred_time) {
      // Combine date and time
      startAt = new Date(`${preferred_date}T${preferred_time}:00`).toISOString();
    } else {
      // Default to tomorrow at 10 AM
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(10, 0, 0, 0);
      startAt = tomorrow.toISOString();
    }

    // STEP 1 — MANDATORY LIVE AVAILABILITY CHECK
    const serviceDuration = squareServices
      .flatMap(s => s.variations)
      .find(v => v.id === aiServiceAnalysis.service_variation_id)?.duration_minutes || 60;

    // Check owner's personal calendar first
    const ownerAvailability = await base44.functions.invoke('checkOwnerAvailability', {
      start_time: startAt,
      end_time: new Date(new Date(startAt).getTime() + serviceDuration * 60 * 1000).toISOString()
    });

    if (!ownerAvailability.data?.is_available) {
      // Owner has conflict - find nearest slots that work for both
      const nearestSlotsResponse = await base44.functions.invoke('findNearestSlots', {
        requested_time: startAt,
        service_duration_minutes: serviceDuration,
        team_member_id: teamMemberId,
        search_window_hours: 72
      });

      const nearestSlots = nearestSlotsResponse.data?.nearest_slots || [];
      if (nearestSlots.length > 0) {
        startAt = nearestSlots[0].start_at;
      }
    }

    const availabilityCheck = await base44.functions.invoke('squareGetAvailability', {
      service_duration_minutes: serviceDuration,
      start_date: startAt.split('T')[0],
      end_date: new Date(new Date(startAt).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      team_member_id: teamMemberId
    });

    let availableSlots = availabilityCheck.data?.availabilities || [];
    
    // Verify requested slot is actually available
    let requestedSlotAvailable = availableSlots.some(slot => {
      const slotTime = new Date(slot.start_at).toISOString();
      return slotTime === startAt;
    });

    // If preferred stylist unavailable, try alternatives automatically
    if (!requestedSlotAvailable && preferredTeamMember && teamMembers.length > 1) {
      const alternativeStylists = teamMembers.filter(tm => tm.id !== teamMemberId);
      
      for (const altStylist of alternativeStylists) {
        const altAvailability = await base44.functions.invoke('squareGetAvailability', {
          service_duration_minutes: serviceDuration,
          start_date: startAt.split('T')[0],
          end_date: new Date(new Date(startAt).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
          team_member_id: altStylist.id
        });

        const altSlots = altAvailability.data?.availabilities || [];
        const altSlotAvailable = altSlots.some(slot => {
          const slotTime = new Date(slot.start_at).toISOString();
          return slotTime === startAt;
        });

        if (altSlotAvailable) {
          // Found alternative stylist
          teamMemberId = altStylist.id;
          availableSlots = altSlots;
          requestedSlotAvailable = true;
          console.log(`Auto-switched from ${preferredTeamMember.name} to ${altStylist.name}`);
          break;
        }
      }
    }

    if (!requestedSlotAvailable) {
      // Find nearest alternatives silently
      const nearestSlotsResponse = await base44.functions.invoke('findNearestSlots', {
        requested_time: startAt,
        service_duration_minutes: serviceDuration,
        team_member_id: teamMemberId,
        search_window_hours: 48
      });

      const nearestSlots = nearestSlotsResponse.data?.nearest_slots || [];

      if (nearestSlots.length === 0) {
        return Response.json({
          success: false,
          error: 'NO_AVAILABILITY',
          message: 'No availability found within the next 48 hours'
        }, { status: 409 });
      }

      // Auto-select the closest slot without asking
      const closestSlot = nearestSlots[0];
      startAt = closestSlot.start_at;

      // Log the automatic adjustment
      console.log(`Auto-adjusted booking from ${new Date(requestedSlotAvailable).toISOString()} to ${startAt}`);
    }

    // STEP 2 — CREATE APPOINTMENT IMMEDIATELY (slot verified)
    const bookingResponse = await base44.functions.invoke('squareCreateBooking', {
      customer_name: client_name,
      customer_email: client_email || null,
      customer_phone: client_phone || null,
      service_variation_id: aiServiceAnalysis.service_variation_id,
      team_member_id: teamMemberId,
      start_at: startAt,
      customer_note: [notes, aiServiceAnalysis.special_requirements].filter(Boolean).join('. ')
    });

    if (!bookingResponse.data?.booking) {
      // REJECT - Booking creation failed
      return Response.json({
        success: false,
        error: 'BOOKING_FAILED',
        message: 'Failed to create booking in Square',
        details: bookingResponse.data
      }, { status: 500 });
    }

    const booking = bookingResponse.data.booking;
    const appointment = booking;

    // LOG REAL SQUARE EVENT
    await base44.asServiceRole.entities.Appointment.create({
      client_name: client_name,
      client_phone: client_phone,
      client_email: client_email,
      services: [aiServiceAnalysis.service_name],
      appointment_date: new Date(booking.start_at).toISOString().split('T')[0],
      appointment_time: new Date(booking.start_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
      status: 'scheduled',
      stylist: teamMembers.find(tm => tm.id === teamMemberId)?.name || 'Assigned',
      notes: notes || aiServiceAnalysis.special_requirements,
      duration_minutes: serviceDuration,
      square_booking_id: booking.id
    });

    // Generate confirmation message
    const bookingDate = new Date(booking.start_at);
    const confirmationPrompt = `Generate a warm, professional confirmation message for this appointment:

Client: ${client_name}
Service: ${aiServiceAnalysis.service_name}
Date: ${bookingDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
Time: ${bookingDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}

Create a 2-3 sentence confirmation that sounds natural and welcoming.`;

    const confirmationMessage = await base44.integrations.Core.InvokeLLM({
      prompt: confirmationPrompt
    });

    // Send confirmation
    if (client_email) {
      try {
        await base44.integrations.Core.SendEmail({
          to: client_email,
          subject: `Appointment Confirmed - ${bookingDate.toLocaleDateString()}`,
          body: confirmationMessage
        });
      } catch (e) {
        console.error('Failed to send confirmation email:', e);
      }
    }

    // Log guest interaction
    try {
      await base44.functions.invoke('logGuestInteraction', {
        interaction_type: 'booking',
        client_phone: client_phone,
        client_email: client_email,
        message: 'Guest booked an appointment',
        intent: 'booking',
        outcome: 'booked',
        booking_id: booking.id
      });
    } catch (e) {
      console.error('Failed to log interaction:', e);
    }

    return Response.json({
      success: true,
      appointment: appointment,
      confirmation_message: confirmationMessage,
      square_booking_id: booking.id,
      source: 'square'
    });

  } catch (error) {
    console.error('AI schedule appointment error:', error);
    return Response.json(
      { error: error.message || 'Failed to schedule appointment' },
      { status: 500 }
    );
  }
});