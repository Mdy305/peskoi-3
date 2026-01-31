import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { appointment_id } = await req.json();

    if (!appointment_id) {
      return Response.json({ error: 'appointment_id required' }, { status: 400 });
    }

    // Get appointment details
    const appointments = await base44.asServiceRole.entities.Appointment.filter({
      id: appointment_id,
      status: 'completed'
    });

    if (!appointments || appointments.length === 0) {
      return Response.json({ error: 'Completed appointment not found' }, { status: 404 });
    }

    const appointment = appointments[0];
    const now = new Date();
    const appointmentDate = new Date(appointment.appointment_date);
    const hoursSinceAppointment = (now - appointmentDate) / (1000 * 60 * 60);

    // Only follow up 2-24 hours after completion
    if (hoursSinceAppointment < 2 || hoursSinceAppointment > 24) {
      return Response.json({ 
        success: false, 
        reason: 'Outside follow-up window' 
      });
    }

    // Check if follow-up already sent
    const existingComms = await base44.asServiceRole.entities.ScheduledCommunication.filter({
      customer_phone: appointment.client_phone,
      communication_type: 'feedback',
      status: 'sent'
    });

    const recentFollowUp = existingComms.find(c => {
      const sentDate = new Date(c.sent_at);
      return (now - sentDate) < 30 * 24 * 60 * 60 * 1000; // Within 30 days
    });

    if (recentFollowUp) {
      return Response.json({ 
        success: false, 
        reason: 'Follow-up already sent recently' 
      });
    }

    // Get customer profile for context
    const profiles = await base44.asServiceRole.entities.CustomerProfile.filter({
      merchant_id: appointment.merchant_id
    });

    const profile = profiles.find(p => {
      const appointments = p.notes?.filter(n => 
        n.created_by?.includes(appointment.client_phone)
      );
      return appointments?.length > 0;
    });

    const isReturning = profile?.total_visits > 1;

    // Generate personalized follow-up using AI
    const prompt = `Generate a brief, warm follow-up message for a salon client.

Context:
- Client: ${appointment.client_name}
- Service: ${appointment.services?.join(', ')}
- Status: ${isReturning ? 'Returning client' : 'New client'}
- Completed: ${hoursSinceAppointment.toFixed(0)} hours ago

Rules:
- Maximum 160 characters (SMS length)
- Warm, not salesy
- ${isReturning ? 'Thank them for coming back' : 'Thank them for trying us'}
- Encourage rebooking naturally
- NO discount offers
- NO review requests (separate flow)
- Sign off with business name

Generate ONLY the message text, nothing else.`;

    const aiResponse = await base44.integrations.Core.InvokeLLM({
      prompt: prompt
    });

    const message = aiResponse?.trim() || `Hi ${appointment.client_name}! Hope you loved your ${appointment.services?.[0]}. We'd love to see you again soon!`;

    // Send immediately
    if (appointment.client_phone) {
      await base44.asServiceRole.functions.invoke('sendSMS', {
        phone_number: appointment.client_phone,
        message: message
      });

      // Log as sent
      await base44.asServiceRole.entities.ScheduledCommunication.create({
        customer_name: appointment.client_name,
        customer_phone: appointment.client_phone,
        communication_type: 'feedback',
        scheduled_for: now.toISOString(),
        message_content: message,
        channel: 'sms',
        status: 'sent',
        sent_at: now.toISOString()
      });
    }

    return Response.json({
      success: true,
      message: message,
      sent: !!appointment.client_phone
    });

  } catch (error) {
    console.error('AI follow-up error:', error);
    return Response.json({ 
      error: error.message 
    }, { status: 500 });
  }
});