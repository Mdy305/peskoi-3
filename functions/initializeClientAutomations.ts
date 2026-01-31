import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { saas_client_id } = await req.json();

    // Check if settings exist
    const existing = await base44.asServiceRole.entities.ClientAutomationSettings.filter({
      saas_client_id
    });

    if (existing && existing.length > 0) {
      return Response.json({
        success: true,
        settings: existing[0]
      });
    }

    // Create default settings
    const settings = await base44.asServiceRole.entities.ClientAutomationSettings.create({
      saas_client_id,
      reminder_enabled: true,
      reminder_hours_before: 24,
      feedback_enabled: true,
      feedback_hours_after: 2,
      birthday_enabled: false,
      communication_channel: 'sms'
    });

    return Response.json({
      success: true,
      settings
    });

  } catch (error) {
    console.error('Initialize automations error:', error);
    return Response.json(
      { error: error.message },
      { status: 500 }
    );
  }
});