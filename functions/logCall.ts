import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { 
      call_sid, 
      from_number, 
      duration, 
      transcript, 
      summary,
      intent,
      outcome,
      appointment_id 
    } = await req.json();

    const callLog = await base44.asServiceRole.entities.CallLog.create({
      call_sid: call_sid || `call_${Date.now()}`,
      from_number,
      to_number: Deno.env.get('TWILIO_PHONE_NUMBER'),
      duration_seconds: duration || 0,
      call_type: 'inkommande',
      status: 'avslutad',
      transcript,
      summary,
      outcome: outcome || 'information',
      appointment_id
    });

    return Response.json({
      success: true,
      log_id: callLog.id
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});