import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Fetch all necessary data
    const [appointments, retentionAnalyses, outreachAttempts, businesses] = await Promise.all([
      base44.asServiceRole.entities.Appointment.list('-appointment_date'),
      base44.asServiceRole.entities.ClientRetentionAnalysis.list(),
      base44.asServiceRole.entities.OutreachAttempt.list(),
      base44.asServiceRole.entities.Business.list()
    ]);

    const business = businesses[0] || {};

    // Build analytics data
    const clientProfiles = {};
    appointments.forEach(apt => {
      const key = apt.client_phone || apt.client_email || apt.client_name;
      if (!clientProfiles[key]) {
        clientProfiles[key] = {
          appointments: [],
          last_visit: null,
          services: {}
        };
      }
      clientProfiles[key].appointments.push(apt);
      if (!clientProfiles[key].last_visit || new Date(apt.appointment_date) > new Date(clientProfiles[key].last_visit)) {
        clientProfiles[key].last_visit = apt.appointment_date;
      }
      apt.services?.forEach(svc => {
        clientProfiles[key].services[svc] = (clientProfiles[key].services[svc] || 0) + 1;
      });
    });

    // Service frequency data
    const serviceFrequency = {};
    const stylistStats = {};
    const monthlyData = {};

    appointments.forEach(apt => {
      apt.services?.forEach(svc => {
        serviceFrequency[svc] = (serviceFrequency[svc] || 0) + 1;
      });

      if (apt.stylist) {
        if (!stylistStats[apt.stylist]) {
          stylistStats[apt.stylist] = { total: 0, revenue: 0, services: {} };
        }
        stylistStats[apt.stylist].total++;
        stylistStats[apt.stylist].revenue += apt.price_estimate || 0;
        apt.services?.forEach(svc => {
          stylistStats[apt.stylist].services[svc] = (stylistStats[apt.stylist].services[svc] || 0) + 1;
        });
      }

      const month = apt.appointment_date.substring(0, 7);
      if (!monthlyData[month]) {
        monthlyData[month] = { appointments: 0, services: {} };
      }
      monthlyData[month].appointments++;
      apt.services?.forEach(svc => {
        monthlyData[month].services[svc] = (monthlyData[month].services[svc] || 0) + 1;
      });
    });

    // AI analysis
    const prompt = `You are an elite business intelligence analyst for PESKOI™, a luxury salon concierge system.

CHURN ANALYSIS DATA:
Total Clients: ${Object.keys(clientProfiles).length}
Retention Analyses: ${retentionAnalyses.length}
At Risk: ${retentionAnalyses.filter(a => a.risk_level === 'high' || a.risk_level === 'critical').length}

RETENTION CAMPAIGNS:
Triggered: ${retentionAnalyses.filter(a => a.campaign_triggered).length}
Returned: ${retentionAnalyses.filter(a => a.campaign_result === 'returned').length}
Declined: ${retentionAnalyses.filter(a => a.campaign_result === 'declined').length}

SERVICE DATA:
${JSON.stringify(serviceFrequency, null, 2)}

MONTHLY TRENDS:
${JSON.stringify(monthlyData, null, 2)}

STYLIST PERFORMANCE:
${JSON.stringify(stylistStats, null, 2)}

Provide executive-level insights. Be concise and confident.

Return ONLY valid JSON:
{
  "churn_insights": {
    "primary_finding": "one sentence",
    "risk_pattern": "one sentence",
    "recommendation": "one sentence"
  },
  "retention_effectiveness": {
    "success_rate": "X%",
    "most_effective_strategy": "strategy name",
    "key_insight": "one sentence"
  },
  "service_trends": {
    "rising": "service name or none",
    "declining": "service name or none",
    "forecast": "one sentence prediction"
  },
  "stylist_analysis": {
    "top_performer": "name or none",
    "trend": "growing/stable/declining",
    "insight": "one sentence"
  }
}`;

    const analytics = await base44.integrations.Core.InvokeLLM({
      prompt: prompt,
      response_json_schema: {
        type: "object",
        properties: {
          churn_insights: {
            type: "object",
            properties: {
              primary_finding: { type: "string" },
              risk_pattern: { type: "string" },
              recommendation: { type: "string" }
            }
          },
          retention_effectiveness: {
            type: "object",
            properties: {
              success_rate: { type: "string" },
              most_effective_strategy: { type: "string" },
              key_insight: { type: "string" }
            }
          },
          service_trends: {
            type: "object",
            properties: {
              rising: { type: "string" },
              declining: { type: "string" },
              forecast: { type: "string" }
            }
          },
          stylist_analysis: {
            type: "object",
            properties: {
              top_performer: { type: "string" },
              trend: { type: "string" },
              insight: { type: "string" }
            }
          }
        }
      }
    });

    return Response.json({
      analytics: analytics,
      raw_data: {
        total_clients: Object.keys(clientProfiles).length,
        total_appointments: appointments.length,
        at_risk_count: retentionAnalyses.filter(a => a.risk_level === 'high' || a.risk_level === 'critical').length,
        campaigns_triggered: retentionAnalyses.filter(a => a.campaign_triggered).length
      }
    });

  } catch (error) {
    console.error('Advanced analytics error:', error);
    return Response.json(
      { error: error.message || 'Failed to generate analytics' },
      { status: 500 }
    );
  }
});