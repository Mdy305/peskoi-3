import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user?.role === 'admin') {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { booking_id, customer_id, service_name, appointment_time } = await req.json();

    // Get customer profile
    const profiles = await base44.entities.CustomerProfile.filter({
      merchant_id: user.square_merchant_id,
      square_customer_id: customer_id
    });

    const profile = profiles[0];
    const customerName = profile?.preferences?.name || 'Valued Client';

    // AI-personalized reminder generation
    const messageRes = await base44.integrations.Core.InvokeLLM({
      prompt: `You are composing a luxury salon appointment reminder.

Customer: ${customerName}
Service: ${service_name}
Appointment: ${appointment_time}
Past Visits: ${profile?.total_visits || 0}
Customer Notes: ${profile?.notes?.[0]?.note || 'None'}

Write a brief, elegant SMS reminder (under 160 chars) that:
- Confirms their appointment
- Feels personal and luxurious
- Includes day/time clearly
- Signs with salon name

Do NOT be generic. Reference their service naturally.`,
      response_json_schema: {
        type: 'object',
        properties: {
          message: { type: 'string' }
        }
      }
    });

    // Send via communication channel
    const sent = await base44.functions.invoke('sendSMS', {
      to: profile?.phone || '',
      message: messageRes.message
    });

    // Log communication
    await base44.entities.ConversationMessage.create({
      merchant_id: user.square_merchant_id,
      square_customer_id: customer_id,
      channel: 'sms',
      direction: 'outbound',
      content: messageRes.message,
      sent_at: new Date().toISOString(),
      metadata: { booking_id, type: 'reminder' }
    });

    return Response.json({
      sent: true,
      message: messageRes.message
    });

  } catch (error) {
    console.error('AI smart reminder error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});