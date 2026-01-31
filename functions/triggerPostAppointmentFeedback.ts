import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get completed appointments from last 24 hours that haven't had feedback requested
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    const today = new Date().toISOString().split('T')[0];

    const appointments = await base44.asServiceRole.entities.Appointment.filter({
      status: 'completed',
      appointment_date: { $gte: yesterday, $lte: today }
    });

    // Get existing review requests to avoid duplicates
    const existingRequests = await base44.asServiceRole.entities.ReviewRequest.list();
    const requestedAppointments = new Set(
      existingRequests.map(r => r.appointment_id).filter(Boolean)
    );

    const feedbackRequests = [];

    for (const apt of appointments) {
      if (requestedAppointments.has(apt.id)) continue;
      if (!apt.client_phone && !apt.client_email) continue;

      // AI determines if client is likely satisfied based on appointment data
      const satisfactionPrompt = `Analyze this appointment to predict client satisfaction:

Appointment:
- Service: ${apt.services?.join(', ')}
- Duration: ${apt.duration_minutes} minutes
- Stylist: ${apt.stylist || 'Not specified'}
- Notes: ${apt.notes || 'None'}

Based on typical salon experience patterns, predict satisfaction level.
Consider:
- Service complexity and duration
- Any notes indicating issues
- Service type (maintenance vs transformation)

Return JSON:`;

      const prediction = await base44.integrations.Core.InvokeLLM({
        prompt: satisfactionPrompt,
        response_json_schema: {
          type: "object",
          properties: {
            predicted_satisfaction: {
              type: "string",
              enum: ["high", "neutral", "low"]
            },
            reasoning: { type: "string" },
            message_tone: {
              type: "string",
              enum: ["enthusiastic", "neutral", "careful"]
            }
          }
        }
      });

      // Generate personalized feedback request message
      const messagePrompt = `Generate a natural, brief SMS asking for feedback after a salon visit.

Client: ${apt.client_name}
Service: ${apt.services?.join(', ')}
Predicted satisfaction: ${prediction.predicted_satisfaction}
Tone: ${prediction.message_tone}

Requirements:
- Maximum 160 characters for SMS
- Warm, not corporate
- Simple yes/no or 1-5 scale question
- Include subtle invitation to share more if they want
- Don't mention "survey" or "feedback form"

Example good message: "Hi Sarah! How did your balayage turn out? Quick thumbs up/down would mean the world 💛"

Return just the message text:`;

      const message = await base44.integrations.Core.InvokeLLM({
        prompt: messagePrompt
      });

      // Create review request record
      const reviewRequest = await base44.asServiceRole.entities.ReviewRequest.create({
        appointment_id: apt.id,
        client_name: apt.client_name,
        client_phone: apt.client_phone,
        client_email: apt.client_email,
        service_date: apt.appointment_date,
        satisfaction_level: prediction.predicted_satisfaction,
        request_type: 'private_feedback',
        status: 'sent',
        sent_date: new Date().toISOString()
      });

      // Send SMS if phone available
      if (apt.client_phone) {
        await base44.integrations.Core.SendEmail({
          to: apt.client_email || 'noreply@peskoi.com',
          subject: `How was your ${apt.services?.[0] || 'service'}?`,
          body: message
        });
      }

      feedbackRequests.push({
        appointment_id: apt.id,
        client_name: apt.client_name,
        message: message,
        predicted_satisfaction: prediction.predicted_satisfaction
      });
    }

    return Response.json({
      requests_sent: feedbackRequests.length,
      appointments_processed: appointments.length,
      feedback_requests: feedbackRequests
    });

  } catch (error) {
    console.error('Post-appointment feedback error:', error);
    return Response.json(
      { error: error.message || 'Failed to trigger feedback' },
      { status: 500 }
    );
  }
});