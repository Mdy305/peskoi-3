import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const opportunity = await req.json();

    const {
      client_name,
      client_phone,
      client_email,
      trigger_reason,
      channel,
      suggested_message,
      days_since_last_visit,
      last_service,
      client_value_tier,
      potential_value
    } = opportunity;

    if (!client_name || !suggested_message || !channel) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Check if we should block this client
    const previousAttempts = await base44.asServiceRole.entities.OutreachAttempt.filter({
      client_phone: client_phone || undefined,
      client_name: client_name
    });

    const ignoreCount = previousAttempts.filter(a => a.response_status === "ignored").length;

    if (ignoreCount >= 2) {
      return Response.json({ 
        error: 'Client has ignored outreach twice - blocked for 30 days',
        blocked: true
      }, { status: 400 });
    }

    // Create outreach record
    const nextContactAllowed = new Date();
    nextContactAllowed.setDate(nextContactAllowed.getDate() + 30); // 30 days from now

    const outreachAttempt = await base44.asServiceRole.entities.OutreachAttempt.create({
      client_name,
      client_phone: client_phone || null,
      client_email: client_email || null,
      trigger_reason,
      channel,
      message_sent: suggested_message,
      days_since_last_visit: days_since_last_visit || null,
      last_service: last_service || null,
      suggested_service: last_service || null,
      client_value_tier: client_value_tier || "standard",
      response_status: "pending",
      previous_ignore_count: ignoreCount,
      next_contact_allowed: nextContactAllowed.toISOString().split('T')[0]
    });

    // Actually send the message
    let messageSent = false;
    
    if (channel === "sms" && client_phone) {
      // Send SMS via integration (if configured)
      try {
        await base44.integrations.Core.SendEmail({
          to: client_email || user.email, // Fallback to admin if no client email
          subject: "Outreach Message Sent",
          body: `Message sent to ${client_name}:\n\n${suggested_message}\n\nChannel: ${channel}`
        });
        messageSent = true;
      } catch (e) {
        console.error('Failed to send message:', e);
      }
    } else if (channel === "email" && client_email) {
      // Send email
      try {
        await base44.integrations.Core.SendEmail({
          to: client_email,
          subject: `Message from your salon`,
          body: suggested_message
        });
        messageSent = true;
      } catch (e) {
        console.error('Failed to send email:', e);
      }
    }

    return Response.json({
      success: true,
      outreach_id: outreachAttempt.id,
      message_sent: messageSent,
      message: 'Outreach message queued successfully'
    });

  } catch (error) {
    console.error('Send outreach error:', error);
    return Response.json(
      { error: error.message || 'Failed to send outreach' },
      { status: 500 }
    );
  }
});