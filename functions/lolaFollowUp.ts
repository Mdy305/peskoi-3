import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Generate follow-up suggestions after COMPLETED appointments only
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { appointment_id } = await req.json();

    if (!appointment_id) {
      return Response.json({ error: 'appointment_id required' }, { status: 400 });
    }

    // Fetch appointment - MUST be completed
    const appointments = await base44.asServiceRole.entities.Appointment.filter({ 
      id: appointment_id 
    });

    if (!appointments || appointments.length === 0) {
      return Response.json({ error: 'Appointment not found' }, { status: 404 });
    }

    const apt = appointments[0];

    // CRITICAL: Only follow up on COMPLETED appointments
    if (apt.status !== 'completed') {
      return Response.json({ 
        error: 'Follow-ups only for completed appointments',
        status: apt.status 
      }, { status: 400 });
    }

    // Get customer profile
    const profiles = await base44.asServiceRole.entities.CustomerProfile.filter({
      merchant_id: apt.merchant_id,
      square_customer_id: apt.square_customer_id
    });

    const profile = profiles[0] || null;

    // Get business info
    const business = await base44.asServiceRole.entities.Business.filter({
      merchant_id: apt.merchant_id
    });

    const businessInfo = business[0] || null;

    // Determine follow-up type based on service and client history
    const followUpType = determineFollowUpType(apt, profile);

    // Generate contextual follow-up
    const res = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `Draft a ${followUpType} follow-up for a COMPLETED appointment:

Client: ${apt.client_name}
Service: ${apt.services?.join(', ')}
Date: ${apt.appointment_date}
Visits: ${profile?.total_visits || 1}
Business: ${businessInfo?.business_name || 'the salon'}

Rules:
- ${followUpType === 'review' ? 'Ask for review ONLY (no rebooking pitch)' : 'Suggest rebooking naturally based on service type'}
- Warm, appreciative tone
- 2 sentences max
- NO pushy language
- NO marketing speak
- Make it feel personal

Return ONLY the message.`,
      response_json_schema: {
        type: "object",
        properties: {
          message: { type: "string" },
          type: { type: "string" }
        }
      }
    });

    return Response.json({
      draft: res.message,
      type: followUpType,
      send_at: calculateFollowUpTime(followUpType),
      appointment: {
        client_name: apt.client_name,
        service: apt.services?.join(', '),
        completed_date: apt.appointment_date
      },
      status: 'draft' // NEVER auto-send
    });

  } catch (error) {
    console.error('Follow-up draft error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});

function determineFollowUpType(apt, profile) {
  // If new client or first few visits -> review request
  if (!profile || profile.total_visits <= 2) {
    return 'review';
  }

  // If regular service that needs maintenance (haircut, color) -> rebooking
  const maintenanceServices = ['haircut', 'cut', 'color', 'highlights', 'balayage'];
  const hasMaintenanceService = apt.services?.some(s => 
    maintenanceServices.some(ms => s.toLowerCase().includes(ms))
  );

  if (hasMaintenanceService) {
    return 'rebook';
  }

  // Default to review request
  return 'review';
}

function calculateFollowUpTime(type) {
  // Review request: 2-4 hours after appointment
  // Rebook suggestion: 3-4 weeks after (for haircuts/color)
  const now = new Date();
  
  if (type === 'review') {
    return new Date(now.getTime() + (3 * 60 * 60 * 1000)).toISOString(); // 3 hours
  } else {
    return new Date(now.getTime() + (21 * 24 * 60 * 60 * 1000)).toISOString(); // 3 weeks
  }
}