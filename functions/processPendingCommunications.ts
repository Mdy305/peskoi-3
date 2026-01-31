import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const now = new Date().toISOString();

    // Get pending communications that are due
    const pending = await base44.asServiceRole.entities.ScheduledCommunication.filter({
      status: 'pending',
      scheduled_for: { $lte: now }
    });

    if (!pending || pending.length === 0) {
      return Response.json({ success: true, sent: 0 });
    }

    let sent = 0;

    for (const comm of pending) {
      try {
        // Send via SMS
        if (comm.channel === 'sms' && comm.customer_phone) {
          const smsResult = await base44.asServiceRole.functions.invoke('sendSMS', {
            phone_number: comm.customer_phone,
            message: comm.message_content
          });
          
          if (smsResult.data?.success) {
            await base44.asServiceRole.entities.ScheduledCommunication.update(comm.id, {
              status: 'sent',
              sent_at: new Date().toISOString()
            });
            sent++;
          } else {
            throw new Error('SMS send failed');
          }
        }
        
        // Send via Email
        if (comm.channel === 'email' && comm.customer_email) {
          await base44.integrations.Core.SendEmail({
            to: comm.customer_email,
            subject: comm.communication_type === 'reminder' ? 'Appointment Reminder' : 'We'd love your feedback',
            body: comm.message_content
          });
          
          await base44.asServiceRole.entities.ScheduledCommunication.update(comm.id, {
            status: 'sent',
            sent_at: new Date().toISOString()
          });
          sent++;
        }

      } catch (error) {
        console.error(`Failed to send communication ${comm.id}:`, error);
        await base44.asServiceRole.entities.ScheduledCommunication.update(comm.id, {
          status: 'failed'
        });
      }
    }

    return Response.json({ success: true, sent });

  } catch (error) {
    console.error('Process communications error:', error);
    return Response.json(
      { error: error.message },
      { status: 500 }
    );
  }
});