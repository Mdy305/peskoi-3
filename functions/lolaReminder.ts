import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Draft personalized pre-appointment reminders (never auto-send)
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { appointment_id } = await req.json();

    if (!appointment_id) {
      return Response.json({ error: 'appointment_id required' }, { status: 400 });
    }

    // Fetch real appointment from Square
    const appointment = await base44.asServiceRole.entities.Appointment.filter({ 
      id: appointment_id 
    });

    if (!appointment || appointment.length === 0) {
      return Response.json({ error: 'Appointment not found' }, { status: 404 });
    }

    const apt = appointment[0];

    // Get customer profile for personalization
    const profiles = await base44.asServiceRole.entities.CustomerProfile.filter({
      merchant_id: apt.merchant_id,
      square_customer_id: apt.square_customer_id
    });

    const profile = profiles[0] || null;
    const isReturning = profile && profile.total_visits > 0;

    // Get business info
    const business = await base44.asServiceRole.entities.Business.filter({
      merchant_id: apt.merchant_id
    });

    const businessInfo = business[0] || null;

    // Draft personalized reminder using AI
    const res = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `Draft a warm, personalized appointment reminder for:

Client: ${apt.client_name} ${isReturning ? '(returning client)' : '(new client)'}
Service: ${apt.services?.join(', ')}
Date: ${apt.appointment_date}
Time: ${apt.appointment_time}
Stylist: ${apt.stylist || 'our team'}
Business: ${businessInfo?.business_name || 'the salon'}

Tone: Warm, professional, valley-girl friendly (like "Heyyy! Just confirming...")
Length: 2-3 sentences max
Include: service, date, time, gentle excitement
NO marketing, NO upsells, NO links

Return ONLY the message text.`,
      response_json_schema: {
        type: "object",
        properties: {
          message: { type: "string" },
          tone: { type: "string" }
        }
      }
    });

    return Response.json({
      draft: res.message,
      tone: res.tone || 'warm',
      appointment: {
        client_name: apt.client_name,
        service: apt.services?.join(', '),
        date: apt.appointment_date,
        time: apt.appointment_time
      },
      send_at: calculateReminderTime(apt.appointment_date, apt.appointment_time),
      status: 'draft' // NEVER auto-send
    });

  } catch (error) {
    console.error('Reminder draft error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});

function calculateReminderTime(date, time) {
  // Suggest sending 24h before appointment
  const aptDate = new Date(`${date} ${time}`);
  const reminderTime = new Date(aptDate.getTime() - (24 * 60 * 60 * 1000));
  return reminderTime.toISOString();
}