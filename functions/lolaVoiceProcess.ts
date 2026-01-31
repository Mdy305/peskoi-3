import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const formData = await req.formData();
    const callSid = formData.get('CallSid');
    const speechResult = formData.get('SpeechResult');
    const from = formData.get('From');
    const to = formData.get('To');

    const base44 = createClientFromRequest(req);

    // Match incoming number to business (multi-tenant)
    const businesses = await base44.asServiceRole.entities.Business.filter({
      twilio_phone_number: to
    });

    if (businesses.length === 0) {
      console.error('No business found for number:', to);
      return new Response(twilioError('Configuration error'), {
        headers: { 'Content-Type': 'text/xml' }
      });
    }
    const business = businesses[0];

    // Detect emotional state from speech
    const emotionalState = await detectEmotionalState(speechResult);

    // Send to LOLA orchestrator
    const lolaResponse = await base44.asServiceRole.functions.invoke('lolaOrchestrator', {
      message: speechResult,
      channel: 'voice',
      client_id: from,
      context: { 
        call_sid: callSid,
        detected_emotion: emotionalState.emotion,
        emotional_intensity: emotionalState.intensity
      }
    });

    const lola = lolaResponse.data;

    // Generate emotionally-aware SSML
    const ssmlRes = await base44.asServiceRole.functions.invoke('lolaVoiceEmotional', {
      text: lola.response,
      emotional_context: {
        emotion: emotionalState.emotion,
        intensity: emotionalState.intensity,
        scenario: lola.intent || 'default'
      }
    });

    const voiceResponse = ssmlRes.data?.ssml || lola.response;

    // Update call log with transcript
    const callLogs = await base44.asServiceRole.entities.CallLog.filter({
      call_sid: callSid
    });
    if (callLogs.length > 0) {
      const log = callLogs[0];
      await base44.asServiceRole.entities.CallLog.update(log.id, {
        transcript: (log.transcript || '') + `\nClient: ${speechResult}\nLola: ${lola.response}`,
        outcome: lola.intent
      });
    }

    // Handle actions
    if (lola.action === 'execute' && lola.execution) {
      if (lola.execution.type === 'booking') {
        await executeBooking(lola.execution, business, from, base44);
      } else if (lola.execution.type === 'cancel') {
        await executeCancel(lola.execution, business, base44);
      }
    }

    // Respond to caller with emotional SSML
    let twiml;
    if (lola.action === 'escalate') {
      const escalateSSML = await base44.asServiceRole.functions.invoke('lolaVoiceEmotional', {
        text: 'Let me connect you with someone who can help.',
        emotional_context: { scenario: 'escalation', emotion: 'empathetic' }
      });
      twiml = `<Response>
        <Say voice="Polly.Joanna">${escalateSSML.data?.ssml || 'Let me connect you with someone who can help.'}</Say>
        <Dial>${business.phone || '+18005551234'}</Dial>
      </Response>`;
    } else if (lola.action === 'clarify') {
      twiml = `<Response>
        <Gather input="speech" action="/api/functions/lolaVoiceProcess" method="POST" timeout="5" speechTimeout="auto">
          <Say voice="Polly.Joanna">${voiceResponse}</Say>
        </Gather>
        <Say voice="Polly.Joanna">Thank you. Goodbye.</Say>
        <Hangup/>
      </Response>`;
    } else {
      twiml = `<Response>
        <Say voice="Polly.Joanna">${voiceResponse}</Say>
        <Hangup/>
      </Response>`;
    }

    return new Response(twiml, {
      headers: { 'Content-Type': 'text/xml' }
    });

  } catch (error) {
    console.error('Voice process error:', error);
    return new Response(twilioError('Processing error'), {
      headers: { 'Content-Type': 'text/xml' }
    });
  }
});

async function executeBooking(execution, business, client_phone, base44) {
  try {
    const bookingRes = await base44.asServiceRole.functions.invoke('universalBooking', {
      service_name: execution.service,
      date: execution.slot.date,
      time: execution.slot.time,
      client_phone: client_phone
    });

    if (bookingRes.data?.success) {
      await base44.asServiceRole.entities.AuditLog.create({
        merchant_id: business.merchant_id,
        action_type: 'lola_booking_created',
        actor: 'LOLA',
        actor_role: 'ai',
        trigger: 'voice_call',
        outcome: 'success',
        timestamp: new Date().toISOString()
      });
    }
  } catch (error) {
    console.error('Booking execution failed:', error);
  }
}

async function executeCancel(execution, business, base44) {
  try {
    await base44.asServiceRole.entities.Appointment.update(execution.appointment_id, {
      status: 'cancelled'
    });

    await base44.asServiceRole.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_booking_cancelled',
      actor: 'LOLA',
      actor_role: 'ai',
      trigger: 'voice_call',
      outcome: 'success',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Cancel execution failed:', error);
  }
}

function detectEmotionalState(speechText) {
  const text = speechText.toLowerCase();
  
  // Frustration indicators
  if (text.includes('frustrated') || text.includes('annoyed') || text.includes('upset') || 
      text.includes('terrible') || text.includes('horrible')) {
    return { emotion: 'frustrated', intensity: 'high' };
  }
  
  // Complaint indicators
  if (text.includes('complaint') || text.includes('problem') || text.includes('issue') ||
      text.includes('wrong') || text.includes('mistake')) {
    return { emotion: 'complaint', intensity: 'medium' };
  }
  
  // Rushed indicators
  if (text.includes('quickly') || text.includes('hurry') || text.includes('rush') ||
      text.includes('urgent') || text.includes('asap')) {
    return { emotion: 'rushed', intensity: 'medium' };
  }
  
  // Excited indicators
  if (text.includes('excited') || text.includes('can\'t wait') || text.includes('amazing') ||
      text.includes('wonderful')) {
    return { emotion: 'excited', intensity: 'medium' };
  }
  
  return { emotion: 'neutral', intensity: 'low' };
}

function twilioError(message) {
  return `<Response>
    <Say voice="Polly.Joanna">I apologize, ${message}. Please call back.</Say>
    <Hangup/>
  </Response>`;
}