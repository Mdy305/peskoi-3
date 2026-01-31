import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { transaction_id } = await req.json();

    // Get transaction
    const transactions = await base44.asServiceRole.entities.WidgetTransaction.filter({
      id: transaction_id,
      status: 'completed'
    });

    if (!transactions || transactions.length === 0) {
      return Response.json({ error: 'Transaction not found' }, { status: 404 });
    }

    const transaction = transactions[0];

    // Get automation settings
    const settings = await base44.asServiceRole.entities.ClientAutomationSettings.filter({
      saas_client_id: transaction.saas_client_id
    });

    if (!settings || settings.length === 0) {
      return Response.json({ success: false, message: 'No automation settings' });
    }

    const config = settings[0];
    const appointmentTime = new Date(transaction.appointment_time);
    const now = new Date();

    // Schedule reminder
    if (config.reminder_enabled && appointmentTime > now) {
      const reminderTime = new Date(appointmentTime.getTime() - (config.reminder_hours_before * 60 * 60 * 1000));
      
      if (reminderTime > now) {
        const message = config.reminder_template
          .replace('{name}', transaction.customer_name)
          .replace('{service}', transaction.service_booked)
          .replace('{time}', appointmentTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }));

        await base44.asServiceRole.entities.ScheduledCommunication.create({
          saas_client_id: transaction.saas_client_id,
          transaction_id: transaction.id,
          customer_name: transaction.customer_name,
          customer_phone: transaction.customer_phone,
          customer_email: transaction.customer_email,
          communication_type: 'reminder',
          scheduled_for: reminderTime.toISOString(),
          message_content: message,
          channel: config.communication_channel === 'both' ? 'sms' : config.communication_channel,
          status: 'pending'
        });
      }
    }

    // Schedule feedback request
    if (config.feedback_enabled) {
      const feedbackTime = new Date(appointmentTime.getTime() + (config.feedback_hours_after * 60 * 60 * 1000));
      
      const message = config.feedback_template
        .replace('{name}', transaction.customer_name)
        .replace('{service}', transaction.service_booked)
        .replace('{link}', 'https://example.com/feedback');

      await base44.asServiceRole.entities.ScheduledCommunication.create({
        saas_client_id: transaction.saas_client_id,
        transaction_id: transaction.id,
        customer_name: transaction.customer_name,
        customer_phone: transaction.customer_phone,
        customer_email: transaction.customer_email,
        communication_type: 'feedback',
        scheduled_for: feedbackTime.toISOString(),
        message_content: message,
        channel: config.communication_channel === 'both' ? 'sms' : config.communication_channel,
        status: 'pending'
      });
    }

    return Response.json({ success: true });

  } catch (error) {
    console.error('Schedule communications error:', error);
    return Response.json(
      { error: error.message },
      { status: 500 }
    );
  }
});