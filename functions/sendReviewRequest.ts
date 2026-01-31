import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { 
      appointment_id, 
      client_name, 
      client_email, 
      client_phone,
      satisfaction_level 
    } = await req.json();

    // Get appointment details
    const appointment = await base44.asServiceRole.entities.Appointment.filter({ id: appointment_id });
    if (!appointment || appointment.length === 0) {
      return Response.json({ error: 'Appointment not found' }, { status: 404 });
    }

    const apt = appointment[0];

    // Determine request type and platform based on satisfaction
    let requestType = "public_review";
    let platform = "google";
    let message = "";

    if (satisfaction_level === "high") {
      // Happy client - request public review
      requestType = "public_review";
      platform = "google";
      message = `Hi ${client_name},\n\nIt was a pleasure taking care of you today. If you loved your experience, we'd truly appreciate a short review — it helps our salon grow.\n\nThank you for choosing us!\n\n[Review Link]`;
    } else if (satisfaction_level === "neutral" || satisfaction_level === "unknown") {
      // Unclear satisfaction - ask for private feedback first
      requestType = "private_feedback";
      platform = "none";
      message = `Hi ${client_name},\n\nThank you for visiting us today. We'd love to hear about your experience.\n\nYour feedback helps us serve you better. Please share any thoughts you have.\n\nWarm regards,\nYour Salon Team`;
    } else if (satisfaction_level === "low") {
      // Unhappy client - route to private resolution, NEVER public review
      requestType = "private_feedback";
      platform = "none";
      message = `Hi ${client_name},\n\nWe noticed your recent visit and want to make sure everything met your expectations.\n\nIf there's anything we can do to improve your experience, please let us know. Your satisfaction is our priority.\n\nWe're here to help.`;
    }

    // Create review request record
    const reviewRequest = await base44.asServiceRole.entities.ReviewRequest.create({
      appointment_id: appointment_id,
      client_name: client_name,
      client_email: client_email,
      client_phone: client_phone,
      service_date: apt.appointment_date,
      satisfaction_level: satisfaction_level,
      request_type: requestType,
      platform: platform,
      status: "sent",
      sent_date: new Date().toISOString(),
      notes: `Automated request based on ${satisfaction_level} satisfaction level`
    });

    // Send the message (SMS or Email)
    if (client_email) {
      await base44.integrations.Core.SendEmail({
        to: client_email,
        subject: requestType === "public_review" 
          ? "We'd Love Your Feedback" 
          : "Your Recent Visit",
        body: message
      });
    }

    // Log the action
    console.log(`Review request sent to ${client_name} (${satisfaction_level} satisfaction)`);

    return Response.json({
      success: true,
      review_request: reviewRequest,
      message: `${requestType === "public_review" ? "Review request" : "Feedback request"} sent successfully`
    });

  } catch (error) {
    console.error('Send review request error:', error);
    return Response.json(
      { error: error.message || 'Failed to send review request' },
      { status: 500 }
    );
  }
});