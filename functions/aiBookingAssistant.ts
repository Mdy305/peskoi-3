import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const { userMessage, conversationHistory = [], square_customer_id, session_id, selected_service_variation_id } = await req.json();

    if (!userMessage) {
      return Response.json({ error: 'Message required' }, { status: 400 });
    }

    // Get Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        text: "I'm unable to check availability right now. Our booking system is currently offline.",
        intent: 'error'
      });
    }

    // Get services and team members
    const servicesResponse = await base44.functions.invoke('squareGetServices', {});
    const teamResponse = await base44.functions.invoke('squareGetTeamMembers', {});
    
    const services = servicesResponse.data?.services || [];
    const teamMembers = teamResponse.data?.team_members || [];

    // Analyze intent with AI + sentiment
    const intentPrompt = `You are a luxury salon booking assistant. Analyze this message for intent AND sentiment.

User Message: "${userMessage}"

Conversation History:
${conversationHistory.map(msg => `${msg.speaker}: ${msg.text}`).join('\n')}

Available Services: ${services.map(s => s.name).join(', ')}
Available Staff: ${teamMembers.map(tm => tm.name).join(', ')}

Determine the intent, sentiment, and extract booking details. Return JSON:
{
  "intent": "book_new" | "cancel" | "reschedule" | "faq" | "inquiry" | "other",
  "faq_category": "services" | "pricing" | "policies" | "hours" | null,
  "sentiment": "positive" | "neutral" | "negative" | "urgent",
  "urgency_reason": "reason if urgent (angry, emergency, complaint, etc.) or null",
  "service_requested": "service name or null",
  "preferred_date": "YYYY-MM-DD or null",
  "preferred_time": "HH:MM or null (24h format)",
  "preferred_stylist": "stylist name or null",
  "client_name": "name if mentioned or null",
  "client_phone": "phone if mentioned or null",
  "client_email": "email if mentioned or null",
  "reschedule_booking_id": "if rescheduling, the booking ID or null",
  "natural_response": "A warm, conversational response to the user"
}`;

    const analysis = await base44.integrations.Core.InvokeLLM({
      prompt: intentPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          intent: { type: "string" },
          faq_category: { type: "string" },
          sentiment: { type: "string" },
          urgency_reason: { type: "string" },
          service_requested: { type: "string" },
          preferred_date: { type: "string" },
          preferred_time: { type: "string" },
          preferred_stylist: { type: "string" },
          client_name: { type: "string" },
          client_phone: { type: "string" },
          client_email: { type: "string" },
          reschedule_booking_id: { type: "string" },
          natural_response: { type: "string" }
        }
      }
    });

    // Flag negative/urgent sentiment for human review
    if (analysis.sentiment === 'negative' || analysis.sentiment === 'urgent') {
      try {
        await base44.asServiceRole.entities.ConversationMessage.create({
          merchant_id: connections[0].merchant_id,
          square_customer_id: square_customer_id || 'unknown',
          channel: 'web',
          direction: 'inbound',
          content: userMessage,
          sent_at: new Date().toISOString(),
          metadata: {
            sentiment: analysis.sentiment,
            urgency_reason: analysis.urgency_reason,
            requires_human_review: true,
            session_id: session_id
          }
        });
      } catch (logError) {
        console.error('Failed to log urgent message:', logError);
      }
    }

    // Handle FAQ intent
    if (analysis.intent === 'faq') {
      let faqResponse = analysis.natural_response;

      if (analysis.faq_category === 'services') {
        const serviceList = services.map(s => {
          const price = s.variations[0]?.price_money?.amount 
            ? `$${(s.variations[0].price_money.amount / 100).toFixed(0)}` 
            : 'Contact us';
          const duration = s.variations[0]?.duration_minutes 
            ? `${s.variations[0].duration_minutes}min` 
            : '';
          return `• ${s.name} - ${price} ${duration ? `(${duration})` : ''}`;
        }).join('\n');

        faqResponse = `${analysis.natural_response}\n\n${serviceList}\n\nWould you like to book any of these?`;
      }

      if (analysis.faq_category === 'pricing') {
        const priceList = services.filter(s => s.variations[0]?.price_money?.amount).map(s => 
          `• ${s.name}: $${(s.variations[0].price_money.amount / 100).toFixed(0)}`
        ).join('\n');

        faqResponse = priceList.length > 0 
          ? `${analysis.natural_response}\n\n${priceList}\n\nReady to book?`
          : analysis.natural_response;
      }

      return Response.json({
        text: faqResponse,
        intent: 'faq',
        sentiment: analysis.sentiment
      });
    }

    // Handle cancellation intent
    if (analysis.intent === 'cancel') {
      const appointments = await base44.asServiceRole.entities.Appointment.filter({
        status: { $in: ['scheduled', 'confirmed'] }
      }, '-appointment_date', 5);

      if (appointments.length === 0) {
        return Response.json({
          text: "I don't see any upcoming appointments. Is there anything else I can help you with?",
          intent: 'cancel',
          sentiment: analysis.sentiment
        });
      }

      // Offer rescheduling immediately
      const nextAppt = appointments[0];
      const service = services.find(s => s.name === nextAppt.services[0]);

      if (service) {
        const startDate = new Date().toISOString().split('T')[0];
        const endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        const availabilityResponse = await base44.asServiceRole.functions.invoke('squareGetAvailability', {
          service_duration_minutes: service.variations[0]?.duration_minutes || 60,
          start_date: startDate,
          end_date: endDate
        });

        const slots = (availabilityResponse.data?.availabilities || []).slice(0, 3);

        if (slots.length > 0) {
          const formattedSlots = slots.map(slot => {
            const date = new Date(slot.start_at);
            return {
              date: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
              time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
              start_at: slot.start_at
            };
          });

          return Response.json({
            text: `I understand you need to cancel your ${nextAppt.services.join(', ')} on ${nextAppt.appointment_date}. Would you like to reschedule instead? Here are some available times:\n\n${formattedSlots.map((s, i) => `${i + 1}. ${s.date} at ${s.time}`).join('\n')}\n\nOr I can proceed with the cancellation if you prefer.`,
            intent: 'cancel_with_reschedule',
            original_booking: {
              id: nextAppt.square_booking_id,
              service: nextAppt.services.join(', '),
              date: nextAppt.appointment_date
            },
            available_slots: formattedSlots,
            sentiment: analysis.sentiment
          });
        }
      }

      return Response.json({
        text: `I can help cancel your ${nextAppt.services.join(', ')} appointment on ${nextAppt.appointment_date}. To proceed, please confirm by replying "Yes, cancel it" or let me know if you'd prefer to reschedule.`,
        intent: 'cancel',
        booking_to_cancel: {
          id: nextAppt.square_booking_id,
          service: nextAppt.services.join(', '),
          date: nextAppt.appointment_date
        },
        sentiment: analysis.sentiment
      });
    }

    // Handle general inquiry
    if (analysis.intent === 'inquiry' || analysis.intent === 'other') {
      return Response.json({
        text: analysis.natural_response,
        intent: analysis.intent,
        sentiment: analysis.sentiment
      });
    }

    // For booking intents, get availability
    if (analysis.intent === 'book_new') {
      // Manage customer intent - transition to SERVICE_SELECTION
      if (square_customer_id) {
        await base44.asServiceRole.functions.invoke('manageCustomerIntent', {
          square_customer_id,
          action: 'select_service',
          channel: 'web',
          intent_data: {
            service_requested: analysis.service_requested,
            preferred_date: analysis.preferred_date,
            preferred_time: analysis.preferred_time
          }
        });
      }

      // Find matching service - prioritize selected service
      let matchedService = null;
      let matchedVariation = null;

      if (selected_service_variation_id) {
        // Use selected service from dropdown
        for (const service of services) {
          const variation = service.variations.find(v => v.id === selected_service_variation_id);
          if (variation) {
            matchedService = service;
            matchedVariation = variation;
            break;
          }
        }
      } else {
        // Try to match from user message
        matchedService = services.find(s => 
          s.name.toLowerCase().includes((analysis.service_requested || '').toLowerCase())
        );
        if (matchedService) {
          matchedVariation = matchedService.variations[0];
        }
      }

      if (!matchedService || !matchedVariation) {
        return Response.json({
          text: `${analysis.natural_response}\n\nWhat service are you interested in? We offer: ${services.map(s => s.name).join(', ')}`,
          intent: 'needs_clarification',
          available_services: services.map(s => s.name)
        });
      }

      // Get availability
      const startDate = analysis.preferred_date || new Date().toISOString().split('T')[0];
      const endDate = new Date(new Date(startDate).getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      
      const duration = matchedVariation.duration_minutes || 60;
      const teamMemberId = analysis.preferred_stylist 
        ? teamMembers.find(tm => tm.name.toLowerCase().includes(analysis.preferred_stylist.toLowerCase()))?.id 
        : null;

      // Transition to AVAILABILITY_CHECK
      if (square_customer_id) {
        await base44.asServiceRole.functions.invoke('manageCustomerIntent', {
          square_customer_id,
          action: 'check_availability',
          channel: 'web',
          intent_data: {
            service_id: matchedService.variations[0]?.id,
            service_name: matchedService.name,
            preferred_date: startDate,
            preferred_time: analysis.preferred_time,
            team_member_id: teamMemberId
          }
        });
      }

      const availabilityResponse = await base44.functions.invoke('squareGetAvailability', {
        service_duration_minutes: duration,
        start_date: startDate,
        end_date: endDate,
        team_member_id: teamMemberId
      });

      const availableSlots = (availabilityResponse.data?.availabilities || []).slice(0, 5);

      if (availableSlots.length === 0) {
        // Suggest alternative dates
        const nextWeekStart = new Date(new Date(startDate).getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        const nextWeekEnd = new Date(new Date(nextWeekStart).getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        
        const altAvailability = await base44.functions.invoke('squareGetAvailability', {
          service_duration_minutes: duration,
          start_date: nextWeekStart,
          end_date: nextWeekEnd,
          team_member_id: teamMemberId
        });

        const altSlots = (altAvailability.data?.availabilities || []).slice(0, 3);

        if (altSlots.length > 0) {
          const formattedAlt = altSlots.map(slot => {
            const date = new Date(slot.start_at);
            return {
              date: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
              time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
              start_at: slot.start_at,
              team_member: teamMembers.find(tm => tm.id === slot.team_member_id)?.name || 'Available'
            };
          });

          return Response.json({
            text: `I don't see availability for ${matchedService.name} in the next two weeks. However, I found these times the following week:\n\n${formattedAlt.map((s, i) => `${i + 1}. ${s.date} at ${s.time}`).join('\n')}\n\nWould any of these work?`,
            intent: 'alternative_availability',
            service_variation_id: matchedService.variations[0]?.id,
            available_slots: formattedAlt,
            needs_confirmation: true,
            booking_details: {
              client_name: analysis.client_name,
              client_phone: analysis.client_phone,
              client_email: analysis.client_email
            }
          });
        }

        return Response.json({
          text: `I don't see any availability for ${matchedService.name} in the next month. Would you like to check a different service or I can add you to our waitlist?`,
          intent: 'no_availability'
        });
      }

      // Format slots
      const formattedSlots = availableSlots.map(slot => {
        const date = new Date(slot.start_at);
        return {
          date: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
          time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
          start_at: slot.start_at,
          team_member: teamMembers.find(tm => tm.id === slot.team_member_id)?.name || 'Available'
        };
      });

      // Check if user's preferred time is available
      const hasPreferredTime = analysis.preferred_date && analysis.preferred_time;
      const preferredSlot = hasPreferredTime ? formattedSlots.find(s => {
        const slotDate = new Date(s.start_at);
        return s.start_at.includes(analysis.preferred_date) && 
               slotDate.getHours() === parseInt(analysis.preferred_time.split(':')[0]);
      }) : null;

      let responseText = analysis.natural_response + '\n\n';
      
      if (preferredSlot) {
        responseText += `Great news! ${preferredSlot.date} at ${preferredSlot.time} is available`;
        if (preferredSlot.team_member !== 'Available') {
          responseText += ` with ${preferredSlot.team_member}`;
        }
        responseText += '. Would you like to book this appointment?';
      } else {
        responseText += `Here are the next available times for ${matchedService.name}:\n\n`;
        formattedSlots.forEach((slot, idx) => {
          responseText += `${idx + 1}. ${slot.date} at ${slot.time}`;
          if (slot.team_member !== 'Available') {
            responseText += ` with ${slot.team_member}`;
          }
          responseText += '\n';
        });
        responseText += '\nWhich time works best for you?';
      }

      return Response.json({
        text: responseText,
        intent: 'show_availability',
        service: matchedService.name,
        service_variation_id: matchedVariation.id,
        service_variation_name: matchedVariation.name,
        available_slots: formattedSlots,
        needs_confirmation: true,
        booking_details: {
          client_name: analysis.client_name,
          client_phone: analysis.client_phone,
          client_email: analysis.client_email
        }
      });
    }

    // Handle rescheduling
    if (analysis.intent === 'reschedule') {
      // Get user's appointments
      const appointments = await base44.entities.Appointment.filter({
        status: 'scheduled'
      });

      if (appointments.length === 0) {
        return Response.json({
          text: "I don't see any upcoming appointments to reschedule. Would you like to book a new appointment?",
          intent: 'no_appointments'
        });
      }

      // If specific booking mentioned, find it
      let targetBooking = null;
      if (analysis.reschedule_booking_id) {
        targetBooking = appointments.find(a => a.square_booking_id === analysis.reschedule_booking_id);
      } else {
        // Use most recent appointment
        targetBooking = appointments[0];
      }

      if (!targetBooking) {
        return Response.json({
          text: `I found ${appointments.length} upcoming appointment(s). Which one would you like to reschedule?`,
          intent: 'needs_clarification',
          appointments: appointments.map(a => ({
            id: a.square_booking_id,
            service: a.services.join(', '),
            date: a.appointment_date,
            time: a.appointment_time
          }))
        });
      }

      // Get availability for rescheduling
      const service = services.find(s => s.name === targetBooking.services[0]);
      if (!service) {
        return Response.json({
          text: "I'm having trouble finding availability for that service. Please contact us directly.",
          intent: 'error'
        });
      }

      const startDate = analysis.preferred_date || new Date().toISOString().split('T')[0];
      const endDate = new Date(new Date(startDate).getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const availabilityResponse = await base44.functions.invoke('squareGetAvailability', {
        service_duration_minutes: service.variations[0]?.duration_minutes || 60,
        start_date: startDate,
        end_date: endDate
      });

      const availableSlots = (availabilityResponse.data?.availabilities || []).slice(0, 5);

      const formattedSlots = availableSlots.map(slot => {
        const date = new Date(slot.start_at);
        return {
          date: date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
          time: date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
          start_at: slot.start_at
        };
      });

      let responseText = `I can help you reschedule your ${targetBooking.services.join(', ')} appointment from ${targetBooking.appointment_date} at ${targetBooking.appointment_time}.\n\nHere are available times:\n\n`;
      formattedSlots.forEach((slot, idx) => {
        responseText += `${idx + 1}. ${slot.date} at ${slot.time}\n`;
      });
      responseText += '\nWhich time would you prefer?';

      return Response.json({
        text: responseText,
        intent: 'reschedule_availability',
        original_booking: {
          id: targetBooking.square_booking_id,
          service: targetBooking.services.join(', '),
          date: targetBooking.appointment_date,
          time: targetBooking.appointment_time
        },
        available_slots: formattedSlots,
        needs_confirmation: true
      });
    }

    return Response.json({
      text: analysis.natural_response,
      intent: analysis.intent,
      sentiment: analysis.sentiment
    });

  } catch (error) {
    console.error('AI booking assistant error:', error);
    return Response.json({
      text: "I apologize, but I'm having trouble processing your request right now. Please try again or contact us directly.",
      intent: 'error',
      sentiment: 'neutral',
      error: error.message
    }, { status: 500 });
  }
});