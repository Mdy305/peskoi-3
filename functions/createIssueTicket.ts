import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { client_id, type, description, urgency } = await req.json();

    // Send email to salon owner about the issue
    const user = await base44.asServiceRole.auth.me();
    
    await base44.integrations.Core.SendEmail({
      to: user.email,
      subject: `[${urgency?.toUpperCase() || 'NORMAL'}] Client Issue: ${type}`,
      body: `Client ID: ${client_id}\nType: ${type}\nUrgency: ${urgency || 'normal'}\n\nDescription:\n${description}\n\n---\nPESKOI Concierge System`
    });

    return Response.json({
      success: true,
      ticket_id: `TICKET-${Date.now()}`
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});