import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Proactive Behavior Engine for LOLA
// Initiates helpful, non-salesy outreach based on patterns

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fetch all clients with appointment history
    const appointments = await base44.asServiceRole.entities.Appointment.list();
    
    // Fetch client memories
    const memories = await base44.asServiceRole.entities.ClientMemory.list();
    
    const opportunities = [];
    const now = new Date();

    // Analyze each client for proactive opportunities
    for (const memory of memories) {
      const clientAppointments = appointments.filter(apt => 
        apt.client_phone === memory.client_id || apt.client_email === memory.client_id
      );

      if (clientAppointments.length === 0) continue;

      // Sort by date
      clientAppointments.sort((a, b) => 
        new Date(b.appointment_date) - new Date(a.appointment_date)
      );

      const lastAppointment = clientAppointments[0];
      const lastVisit = new Date(lastAppointment.appointment_date);
      const daysSinceLastVisit = Math.floor((now - lastVisit) / (1000 * 60 * 60 * 24));

      // Calculate average visit interval
      let avgInterval = 0;
      if (clientAppointments.length > 1) {
        const intervals = [];
        for (let i = 0; i < clientAppointments.length - 1; i++) {
          const date1 = new Date(clientAppointments[i].appointment_date);
          const date2 = new Date(clientAppointments[i + 1].appointment_date);
          intervals.push(Math.abs(date1 - date2) / (1000 * 60 * 60 * 24));
        }
        avgInterval = intervals.reduce((sum, val) => sum + val, 0) / intervals.length;
      }

      // Opportunity 1: Overdue for typical pattern
      if (avgInterval > 0 && daysSinceLastVisit > avgInterval * 1.2) {
        opportunities.push({
          client_id: memory.client_id,
          client_name: memory.client_name,
          type: 'overdue_pattern',
          priority: 'medium',
          message: generateProactiveMessage('overdue', {
            name: memory.client_name,
            service: lastAppointment.services?.[0],
            days: daysSinceLastVisit
          }),
          last_visit: lastVisit.toISOString(),
          days_since: daysSinceLastVisit
        });
      }

      // Opportunity 2: Service maintenance cycle
      const serviceMaintenanceCycles = {
        'color': 42, // 6 weeks
        'highlights': 56, // 8 weeks
        'balayage': 84, // 12 weeks
        'haircut': 35, // 5 weeks
        'trim': 28 // 4 weeks
      };

      const lastService = lastAppointment.services?.[0]?.toLowerCase();
      const maintenanceDays = serviceMaintenanceCycles[lastService];

      if (maintenanceDays && daysSinceLastVisit >= maintenanceDays - 7 && daysSinceLastVisit <= maintenanceDays + 7) {
        opportunities.push({
          client_id: memory.client_id,
          client_name: memory.client_name,
          type: 'service_maintenance',
          priority: 'high',
          message: generateProactiveMessage('maintenance', {
            name: memory.client_name,
            service: lastService
          }),
          last_visit: lastVisit.toISOString(),
          days_since: daysSinceLastVisit
        });
      }

      // Opportunity 3: VIP touch (for repeat clients)
      if (memory.behavior_pattern === 'repeat_client' && daysSinceLastVisit > 60) {
        opportunities.push({
          client_id: memory.client_id,
          client_name: memory.client_name,
          type: 'vip_touch',
          priority: 'low',
          message: generateProactiveMessage('vip', {
            name: memory.client_name
          }),
          last_visit: lastVisit.toISOString(),
          days_since: daysSinceLastVisit
        });
      }
    }

    // Filter out clients who have rejections for proactive outreach
    const filteredOpportunities = [];
    for (const opp of opportunities) {
      const memory = memories.find(m => m.client_id === opp.client_id);
      const hasRejectedProactive = memory?.rejections?.some(r => 
        r.type === 'proactive_outreach'
      );
      
      if (!hasRejectedProactive) {
        filteredOpportunities.push(opp);
      }
    }

    return Response.json({
      opportunities: filteredOpportunities,
      total: filteredOpportunities.length
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});

function generateProactiveMessage(type, context) {
  const templates = {
    overdue: `Hi ${context.name}! It's been a while since your last ${context.service}. Would you like to get back on schedule? I have some availability this week.`,
    maintenance: `Hi ${context.name}! Your ${context.service} is due for a refresh. Want to book your next appointment?`,
    vip: `Hi ${context.name}! Haven't seen you in a bit. Just checking in — let me know if you'd like to schedule anything. No pressure!`
  };

  return templates[type] || templates.vip;
}