import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { getAdapter } from './adapters/adapterFactory.js';

/**
 * LOLA Client Messaging
 * Autonomous handling of client inquiries
 * "What time is my appointment?" → instant answer
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { client_id, client_phone, client_email, message, channel } = await req.json();

    // Get business and adapter
    const businesses = await base44.asServiceRole.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ error: 'No business configured' }, { status: 400 });
    }

    const business = businesses[0];
    const adapter = getAdapter(business.booking_platform || 'square', business);

    // Detect intent and respond
    const response = await handleClientMessage(base44, adapter, business, {
      client_id,
      client_phone,
      client_email,
      message,
      channel: channel || 'sms'
    });

    // Store conversation
    await base44.asServiceRole.entities.ConversationMessage.create({
      client_id,
      client_phone,
      client_email,
      message_from: 'client',
      message_text: message,
      channel,
      intent: response.intent,
      resolved: response.resolved
    });

    if (response.reply) {
      await base44.asServiceRole.entities.ConversationMessage.create({
        client_id,
        client_phone,
        client_email,
        message_from: 'lola',
        message_text: response.reply,
        channel,
        intent: response.intent,
        resolved: response.resolved
      });
    }

    return Response.json(response);

  } catch (error) {
    console.error('Client messaging error:', error);
    return Response.json({ 
      error: 'Failed to process message',
      resolved: false 
    }, { status: 500 });
  }
});

async function handleClientMessage(base44, adapter, business, { client_id, client_phone, client_email, message, channel }) {
  const lowerMessage = message.toLowerCase();

  // Intent: Check appointment time
  if (lowerMessage.includes('what time') || lowerMessage.includes('when is my')) {
    const booking = await findClientUpcomingBooking(adapter, client_id, client_phone, client_email);
    
    if (booking) {
      const time = formatAppointmentTime(booking);
      const services = (booking.services || booking.service_names || []).join(', ');
      
      return {
        intent: 'check_appointment_time',
        resolved: true,
        reply: `Your ${services} appointment is ${time}. See you then!`
      };
    }
    
    return {
      intent: 'check_appointment_time',
      resolved: false,
      reply: "I don't see an upcoming appointment for you. Want to book one?"
    };
  }

  // Intent: Reschedule
  if (lowerMessage.includes('reschedule') || lowerMessage.includes('change') || lowerMessage.includes('move')) {
    const booking = await findClientUpcomingBooking(adapter, client_id, client_phone, client_email);
    
    if (booking) {
      return {
        intent: 'reschedule_request',
        resolved: false,
        reply: "I can help you reschedule. What day works better for you?",
        requires_followup: true,
        booking_id: booking.id
      };
    }
    
    return {
      intent: 'reschedule_request',
      resolved: false,
      reply: "I don't see an upcoming appointment. Want to book something new?"
    };
  }

  // Intent: Cancel
  if (lowerMessage.includes('cancel')) {
    const booking = await findClientUpcomingBooking(adapter, client_id, client_phone, client_email);
    
    if (booking) {
      return {
        intent: 'cancel_request',
        resolved: false,
        reply: "Got it. Should I cancel your appointment, or would you prefer to reschedule instead?",
        requires_confirmation: true,
        booking_id: booking.id
      };
    }
    
    return {
      intent: 'cancel_request',
      resolved: false,
      reply: "I don't see an upcoming appointment to cancel."
    };
  }

  // Intent: Book appointment
  if (lowerMessage.includes('book') || lowerMessage.includes('appointment') || lowerMessage.includes('available')) {
    return {
      intent: 'booking_inquiry',
      resolved: false,
      reply: "I'd love to help you book! What service are you looking for?",
      requires_followup: true
    };
  }

  // Intent: Hours/Location
  if (lowerMessage.includes('hours') || lowerMessage.includes('open') || lowerMessage.includes('address') || lowerMessage.includes('location')) {
    const address = business.address || '';
    const phone = business.phone || '';
    const hours = business.business_hours?.monday?.open && business.business_hours?.monday?.close
      ? `${business.business_hours.monday.open} - ${business.business_hours.monday.close}`
      : 'Please call for hours';
    
    return {
      intent: 'business_info',
      resolved: true,
      reply: `We're at ${address}. Hours: ${hours}. ${phone ? `Call us at ${phone}.` : ''}`
    };
  }

  // Intent: Pricing
  if (lowerMessage.includes('price') || lowerMessage.includes('cost') || lowerMessage.includes('how much')) {
    return {
      intent: 'pricing_inquiry',
      resolved: false,
      reply: "Prices vary by service. What are you interested in?",
      requires_followup: true
    };
  }

  // Default: Forward to human or general response
  return {
    intent: 'general_inquiry',
    resolved: false,
    reply: "Let me help you with that. Can you tell me a bit more?",
    requires_followup: true
  };
}

async function findClientUpcomingBooking(adapter, client_id, client_phone, client_email) {
  try {
    const bookings = await adapter.getBookings();
    const today = new Date().toISOString().split('T')[0];
    
    return bookings.find(b => {
      const matchesClient = 
        (client_id && (b.customer_id === client_id || b.client_id === client_id)) ||
        (client_phone && (b.customer_phone === client_phone || b.client_phone === client_phone)) ||
        (client_email && (b.customer_email === client_email || b.client_email === client_email));
      
      const appointmentDate = b.start_at || b.appointment_date || '';
      const isFuture = appointmentDate >= today;
      const notCancelled = !(b.status || '').toLowerCase().includes('cancel');
      
      return matchesClient && isFuture && notCancelled;
    });
  } catch {
    return null;
  }
}

function formatAppointmentTime(booking) {
  try {
    const dateStr = booking.start_at || booking.appointment_date;
    const date = new Date(dateStr);
    
    const dayOfWeek = date.toLocaleDateString('en-US', { weekday: 'long' });
    const month = date.toLocaleDateString('en-US', { month: 'long' });
    const day = date.getDate();
    const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    
    return `${dayOfWeek}, ${month} ${day} at ${time}`;
  } catch {
    return 'soon';
  }
}