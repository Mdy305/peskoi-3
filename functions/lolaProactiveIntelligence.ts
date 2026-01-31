import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get business context
    const businesses = await base44.entities.Business.list();
    if (!businesses || businesses.length === 0) {
      return Response.json({ 
        churnRisks: [], 
        upsellOpportunities: [], 
        followUpSequences: [] 
      });
    }

    const business = businesses[0];

    // Fetch appointments and clients
    const appointments = await base44.entities.Appointment.list('-appointment_date');
    const outreachAttempts = await base44.entities.OutreachAttempt.list('-created_date');

    // Analyze churn risks
    const churnRisks = await identifyChurnRisks(appointments, business);

    // Identify upsell opportunities
    const upsellOpportunities = await identifyUpsells(appointments, business);

    // Generate follow-up sequences
    const followUpSequences = await generateFollowUpSequences(
      appointments,
      outreachAttempts,
      business
    );

    return Response.json({
      churnRisks,
      upsellOpportunities,
      followUpSequences,
      summary: generateSummary(churnRisks, upsellOpportunities, followUpSequences)
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});

async function identifyChurnRisks(appointments, business) {
  const clientActivity = {};
  const today = new Date();

  // Group appointments by client
  appointments.forEach(apt => {
    if (!clientActivity[apt.client_name]) {
      clientActivity[apt.client_name] = {
        client_name: apt.client_name,
        client_phone: apt.client_phone,
        client_email: apt.client_email,
        appointments: [],
        last_visit: null,
        total_visits: 0
      };
    }

    const aptDate = new Date(apt.appointment_date);
    clientActivity[apt.client_name].appointments.push(apt);
    
    if (!clientActivity[apt.client_name].last_visit || aptDate > new Date(clientActivity[apt.client_name].last_visit)) {
      clientActivity[apt.client_name].last_visit = apt.appointment_date;
    }
    
    if (apt.status === 'completed') {
      clientActivity[apt.client_name].total_visits++;
    }
  });

  // Identify at-risk clients
  const atRisk = [];

  Object.values(clientActivity).forEach(client => {
    if (!client.last_visit || client.total_visits === 0) return;

    const daysSinceLastVisit = Math.floor(
      (today - new Date(client.last_visit)) / (1000 * 60 * 60 * 24)
    );

    // Churn risk logic
    let riskLevel = null;
    let reason = null;

    if (client.total_visits >= 5 && daysSinceLastVisit > 90) {
      riskLevel = 'critical';
      reason = 'Loyal client inactive 90+ days';
    } else if (client.total_visits >= 3 && daysSinceLastVisit > 60) {
      riskLevel = 'high';
      reason = 'Regular client overdue';
    } else if (daysSinceLastVisit > 45) {
      riskLevel = 'medium';
      reason = 'Extended absence';
    }

    if (riskLevel) {
      atRisk.push({
        ...client,
        risk_level: riskLevel,
        reason,
        days_since_last_visit: daysSinceLastVisit,
        suggested_action: generateChurnAction(client, riskLevel, business)
      });
    }
  });

  // Sort by risk level
  const riskOrder = { critical: 0, high: 1, medium: 2 };
  return atRisk
    .sort((a, b) => riskOrder[a.risk_level] - riskOrder[b.risk_level])
    .slice(0, 10);
}

async function identifyUpsells(appointments, business) {
  const clientServices = {};
  const upsells = [];

  // Track what services each client has received
  appointments.forEach(apt => {
    if (!clientServices[apt.client_name]) {
      clientServices[apt.client_name] = {
        client_name: apt.client_name,
        client_phone: apt.client_phone,
        client_email: apt.client_email,
        services_received: new Set(),
        last_appointment: null
      };
    }

    if (apt.services) {
      apt.services.forEach(s => clientServices[apt.client_name].services_received.add(s.toLowerCase()));
    }

    const aptDate = new Date(apt.appointment_date);
    if (!clientServices[apt.client_name].last_appointment || 
        aptDate > new Date(clientServices[apt.client_name].last_appointment)) {
      clientServices[apt.client_name].last_appointment = apt.appointment_date;
    }
  });

  // Upsell logic
  Object.values(clientServices).forEach(client => {
    const services = Array.from(client.services_received);
    
    // Only recent clients (within 30 days)
    const daysSinceLastVisit = Math.floor(
      (new Date() - new Date(client.last_appointment)) / (1000 * 60 * 60 * 24)
    );
    
    if (daysSinceLastVisit > 30) return;

    // Suggest color treatment if they've done multiple cuts
    if (services.some(s => s.includes('cut') || s.includes('trim')) && 
        !services.some(s => s.includes('color'))) {
      upsells.push({
        ...client,
        upsell_type: 'color_treatment',
        reason: 'Regular cuts, no color services',
        suggested_service: 'Color Treatment',
        message: generateUpsellMessage(client.client_name, 'color')
      });
    }

    // Suggest treatment if they've done color
    if (services.some(s => s.includes('color')) && 
        !services.some(s => s.includes('treatment') || s.includes('conditioning'))) {
      upsells.push({
        ...client,
        upsell_type: 'conditioning_treatment',
        reason: 'Color service without treatment',
        suggested_service: 'Deep Conditioning',
        message: generateUpsellMessage(client.client_name, 'treatment')
      });
    }

    // Suggest styling if they only do basic services
    if (services.length === 1 && !services.some(s => s.includes('style') || s.includes('blowout'))) {
      upsells.push({
        ...client,
        upsell_type: 'styling',
        reason: 'Single service client',
        suggested_service: 'Blowout & Style',
        message: generateUpsellMessage(client.client_name, 'styling')
      });
    }
  });

  return upsells.slice(0, 10);
}

async function generateFollowUpSequences(appointments, outreachAttempts, business) {
  const sequences = [];
  const today = new Date();

  // Group completed appointments by client
  const completedAppts = appointments.filter(a => a.status === 'completed');
  const clientLastCompleted = {};

  completedAppts.forEach(apt => {
    const aptDate = new Date(apt.appointment_date);
    if (!clientLastCompleted[apt.client_name] || 
        aptDate > new Date(clientLastCompleted[apt.client_name].appointment_date)) {
      clientLastCompleted[apt.client_name] = apt;
    }
  });

  // Check if client needs follow-up
  Object.values(clientLastCompleted).forEach(apt => {
    const daysSince = Math.floor(
      (today - new Date(apt.appointment_date)) / (1000 * 60 * 60 * 24)
    );

    // Skip if already reached out recently
    const recentOutreach = outreachAttempts.some(o => 
      o.client_name === apt.client_name && 
      Math.floor((today - new Date(o.created_date)) / (1000 * 60 * 60 * 24)) < 14
    );

    if (recentOutreach) return;

    // Follow-up timing based on service type
    let shouldFollowUp = false;
    let followUpType = null;
    let message = null;

    // Thank you + rebooking (3 days after completed)
    if (daysSince === 3) {
      shouldFollowUp = true;
      followUpType = 'thank_you_rebook';
      message = `Hey ${apt.client_name}! Hope you're loving your ${apt.services?.join(', ')}! Want to lock in your next appointment?`;
    }

    // Rebooking reminder (4-6 weeks depending on service)
    const isColorService = apt.services?.some(s => s.toLowerCase().includes('color'));
    const rebookWindow = isColorService ? 28 : 42; // 4 weeks for color, 6 for cuts

    if (daysSince >= rebookWindow && daysSince <= rebookWindow + 7) {
      shouldFollowUp = true;
      followUpType = 'rebook_reminder';
      message = `Hi ${apt.client_name}! It's been about ${Math.floor(daysSince / 7)} weeks since your last visit. Ready to come back in?`;
    }

    if (shouldFollowUp) {
      sequences.push({
        client_name: apt.client_name,
        client_phone: apt.client_phone,
        client_email: apt.client_email,
        sequence_type: followUpType,
        trigger_date: apt.appointment_date,
        days_since_trigger: daysSince,
        last_service: apt.services?.join(', '),
        message,
        channel: 'sms',
        auto_send: daysSince <= rebookWindow + 3 // Only auto-send within window
      });
    }
  });

  return sequences.slice(0, 15);
}

function generateChurnAction(client, riskLevel, business) {
  if (riskLevel === 'critical') {
    return `Personal call + VIP offer: "${client.client_name}, we miss you! We'd love to have you back. How about 20% off your next visit?"`;
  } else if (riskLevel === 'high') {
    return `Text with incentive: "Hi ${client.client_name}! It's been a while. Want to book your next appointment? We have some new services you'd love."`;
  } else {
    return `Soft reminder: "Hey ${client.client_name}! Just checking in. Ready for your next visit?"`;
  }
}

function generateUpsellMessage(clientName, upsellType) {
  const messages = {
    color: `Hey ${clientName}! Have you thought about adding some color? It would look amazing with your cut.`,
    treatment: `Hi ${clientName}! After your color, a deep conditioning treatment would keep your hair looking incredible. Want to add it to your next visit?`,
    styling: `${clientName}, want to treat yourself to a blowout next time? It's the perfect finishing touch.`
  };

  return messages[upsellType] || `${clientName}, we have some services I think you'd love. Let's talk!`;
}

function generateSummary(churnRisks, upsells, followUps) {
  const critical = churnRisks.filter(r => r.risk_level === 'critical').length;
  const high = churnRisks.filter(r => r.risk_level === 'high').length;
  
  let summary = [];
  
  if (critical > 0) {
    summary.push(`${critical} VIP client${critical > 1 ? 's' : ''} at critical churn risk`);
  }
  
  if (high > 0) {
    summary.push(`${high} client${high > 1 ? 's' : ''} overdue for rebooking`);
  }
  
  if (upsells.length > 0) {
    summary.push(`${upsells.length} upsell opportunit${upsells.length > 1 ? 'ies' : 'y'} ready`);
  }
  
  if (followUps.length > 0) {
    const autoSend = followUps.filter(f => f.auto_send).length;
    summary.push(`${autoSend} follow-up${autoSend > 1 ? 's' : ''} queued to send`);
  }
  
  return summary.join('. ') || 'All clients engaged and healthy';
}