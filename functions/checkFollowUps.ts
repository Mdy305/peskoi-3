import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get all pending outreach attempts older than 48 hours
    const cutoffDate = new Date();
    cutoffDate.setHours(cutoffDate.getHours() - 48);

    const pendingOutreach = await base44.asServiceRole.entities.OutreachAttempt.filter({
      response_status: 'pending'
    });

    let followUpsTriggered = 0;

    for (const attempt of pendingOutreach) {
      const createdDate = new Date(attempt.created_date);
      
      // Skip if not old enough or already has follow-up
      if (createdDate > cutoffDate || attempt.previous_ignore_count >= 2) {
        continue;
      }

      // Check if this client has high engagement history
      const clientHistory = await base44.asServiceRole.entities.OutreachAttempt.filter({
        $or: [
          { client_phone: attempt.client_phone },
          { client_email: attempt.client_email }
        ]
      });

      const responseRate = clientHistory.filter(h => 
        h.response_status === 'responded' || h.response_status === 'booked'
      ).length / Math.max(clientHistory.length, 1);

      // Only follow up if client has decent engagement history (>25% response rate)
      if (responseRate < 0.25 && clientHistory.length > 2) {
        // Mark as ignored, increase ignore count
        await base44.asServiceRole.entities.OutreachAttempt.update(attempt.id, {
          response_status: 'ignored',
          previous_ignore_count: (attempt.previous_ignore_count || 0) + 1,
          next_contact_allowed: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
        });
        continue;
      }

      // Generate gentle follow-up
      const followUpPrompt = `Generate a subtle follow-up message for a client who hasn't responded.

Original message sent 48 hours ago:
"${attempt.message_sent}"

Create a brief, natural check-in (max 140 chars) that:
- Feels personal, not pushy
- Offers value or new information
- Easy to respond to
- NO "just checking in"
- NO "did you get my message"

Return ONLY the message text.`;

      const followUpMessage = await base44.integrations.Core.InvokeLLM({
        prompt: followUpPrompt
      });

      // Send follow-up
      if (attempt.channel === 'email' && attempt.client_email) {
        await base44.integrations.Core.SendEmail({
          to: attempt.client_email,
          subject: 'Quick thought',
          body: followUpMessage
        });
      }

      // Log follow-up
      await base44.asServiceRole.entities.OutreachAttempt.create({
        client_name: attempt.client_name,
        client_phone: attempt.client_phone,
        client_email: attempt.client_email,
        trigger_reason: 'follow_up',
        channel: attempt.channel,
        message_sent: followUpMessage,
        response_status: 'pending',
        client_value_tier: attempt.client_value_tier,
        previous_ignore_count: attempt.previous_ignore_count || 0
      });

      // Mark original as followed up
      await base44.asServiceRole.entities.OutreachAttempt.update(attempt.id, {
        response_status: 'declined'
      });

      followUpsTriggered++;
    }

    return Response.json({
      success: true,
      follow_ups_sent: followUpsTriggered
    });

  } catch (error) {
    console.error('Check follow-ups error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});