import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get all appointments
    const appointments = await base44.asServiceRole.entities.Appointment.list('-appointment_date');
    
    // Get all previous outreach attempts
    const outreachAttempts = await base44.asServiceRole.entities.OutreachAttempt.list();

    // AI-driven seasonal analysis
    const today = new Date();
    const currentMonth = today.getMonth();
    const currentSeason = getSeason(currentMonth);
    
    // Analyze historical seasonal patterns
    const seasonalInsights = await analyzeSeasonalPatterns(base44, appointments, currentSeason);

    // Build client profiles
    const clientProfiles = {};
    appointments.forEach(apt => {
      const key = apt.client_phone || apt.client_email || apt.client_name;
      if (!clientProfiles[key]) {
        clientProfiles[key] = {
          client_name: apt.client_name,
          client_phone: apt.client_phone,
          client_email: apt.client_email,
          appointments: [],
          total_spend: 0,
          last_visit: null
        };
      }
      clientProfiles[key].appointments.push(apt);
      if (apt.price_estimate) {
        clientProfiles[key].total_spend += apt.price_estimate;
      }
      
      // Track most recent visit
      if (!clientProfiles[key].last_visit || apt.appointment_date > clientProfiles[key].last_visit) {
        clientProfiles[key].last_visit = apt.appointment_date;
        clientProfiles[key].last_service = apt.services?.[0] || "service";
      }
    });

    // Build outreach block map
    const outreachBlocks = {};
    outreachAttempts.forEach(attempt => {
      const key = attempt.client_phone || attempt.client_email || attempt.client_name;
      if (!outreachBlocks[key]) {
        outreachBlocks[key] = {
          ignore_count: 0,
          next_contact_allowed: null
        };
      }
      if (attempt.response_status === "ignored") {
        outreachBlocks[key].ignore_count++;
      }
      if (attempt.next_contact_allowed) {
        outreachBlocks[key].next_contact_allowed = attempt.next_contact_allowed;
      }
    });

    const opportunities = [];

    // Analyze each client
    Object.values(clientProfiles).forEach(client => {
      const key = client.client_phone || client.client_email || client.client_name;
      const block = outreachBlocks[key];

      // Skip if blocked
      if (block?.ignore_count >= 2) {
        return;
      }
      if (block?.next_contact_allowed && new Date(block.next_contact_allowed) > today) {
        return;
      }

      if (!client.last_visit) return;

      const daysSinceLastVisit = Math.floor((today - new Date(client.last_visit)) / (1000 * 60 * 60 * 24));
      
      // Determine client value tier
      const avgSpend = client.total_spend / client.appointments.length;
      let clientValueTier = "standard";
      if (client.total_spend > 2000 || avgSpend > 200) {
        clientValueTier = "vip";
      } else if (client.total_spend > 800 || avgSpend > 120) {
        clientValueTier = "high";
      } else if (client.total_spend > 300) {
        clientValueTier = "medium";
      }

      // TRIGGER LOGIC
      let triggerReason = null;
      let suggestedMessage = null;
      let channel = "sms";

      // VIP clients - special handling
      if (clientValueTier === "vip") {
        if (daysSinceLastVisit > 60) {
          triggerReason = "vip_inactive";
          suggestedMessage = `Hi ${client.client_name}, I noticed you're due for a refresh. I have availability this week if you'd like me to reserve something for you.`;
          channel = "sms"; // VIPs get SMS or voice
        } else if (daysSinceLastVisit > 45) {
          triggerReason = "vip_touch";
          suggestedMessage = `Hi ${client.client_name}, we just opened a spot this Friday that would suit your last service perfectly. Would you like me to secure it?`;
        }
      }

      // Overdue rebook (standard clients)
      if (!triggerReason && daysSinceLastVisit > 90) {
        triggerReason = "overdue_rebook";
        suggestedMessage = `Hi ${client.client_name}, it's been a while since your last visit. Would you like me to reserve Friday or Saturday for your next ${client.last_service}?`;
      }

      // Repeatable service cycle
      if (!triggerReason && daysSinceLastVisit >= 45 && daysSinceLastVisit <= 60) {
        if (client.last_service?.toLowerCase().includes("color") || 
            client.last_service?.toLowerCase().includes("balayage") ||
            client.last_service?.toLowerCase().includes("highlights")) {
          triggerReason = "repeatable_service";
          suggestedMessage = `Hi ${client.client_name}, time for a refresh! Would you like me to book your ${client.last_service} for this week or next?`;
        }
      }

      // AI-driven seasonal service detection
      if (!triggerReason && seasonalInsights.relevantServices.length > 0) {
        const clientSeasonalMatch = seasonalInsights.relevantServices.find(s => 
          client.appointments.some(apt => 
            apt.services?.some(svc => 
              svc.toLowerCase().includes(s.service_keyword.toLowerCase())
            )
          )
        );

        if (clientSeasonalMatch) {
          const lastSeasonalVisit = client.appointments
            .filter(apt => apt.services?.some(svc => 
              svc.toLowerCase().includes(clientSeasonalMatch.service_keyword.toLowerCase())
            ))
            .sort((a, b) => new Date(b.appointment_date) - new Date(a.appointment_date))[0];

          if (lastSeasonalVisit) {
            const daysSinceSeasonalService = Math.floor(
              (today - new Date(lastSeasonalVisit.appointment_date)) / (1000 * 60 * 60 * 24)
            );

            // Trigger if it's been 90+ days since their seasonal service
            if (daysSinceSeasonalService >= 90) {
              triggerReason = "seasonal_service";
              const stylistName = lastSeasonalVisit.stylist;
              suggestedMessage = clientSeasonalMatch.message_template
                .replace("{client_name}", client.client_name)
                .replace("{service}", clientSeasonalMatch.service_name)
                .replace("{stylist}", stylistName ? ` with ${stylistName}` : "");
            }
          }
        }
      }

      // If we have a trigger, add to opportunities
      if (triggerReason && suggestedMessage) {
        opportunities.push({
          client_name: client.client_name,
          client_phone: client.client_phone,
          client_email: client.client_email,
          trigger_reason: triggerReason,
          channel: channel,
          suggested_message: suggestedMessage,
          days_since_last_visit: daysSinceLastVisit,
          last_service: client.last_service,
          client_value_tier: clientValueTier,
          potential_value: Math.round(avgSpend)
        });
      }
    });

    // Sort by potential value (VIPs and high-value first)
    opportunities.sort((a, b) => {
      const tierWeight = { vip: 4, high: 3, medium: 2, standard: 1 };
      return (tierWeight[b.client_value_tier] * 1000 + b.potential_value) - 
             (tierWeight[a.client_value_tier] * 1000 + a.potential_value);
    });

    return Response.json({
      opportunities: opportunities.slice(0, 20), // Top 20 opportunities
      total_analyzed: Object.keys(clientProfiles).length
    });

  } catch (error) {
    console.error('Identify opportunities error:', error);
    return Response.json(
      { error: error.message || 'Failed to identify opportunities' },
      { status: 500 }
    );
  }
});

// Helper: Determine current season
function getSeason(month) {
  if (month >= 2 && month <= 4) return "spring";
  if (month >= 5 && month <= 7) return "summer";
  if (month >= 8 && month <= 10) return "fall";
  return "winter";
}

// AI-driven seasonal pattern analysis
async function analyzeSeasonalPatterns(base44, appointments, currentSeason) {
  try {
    // Aggregate service frequency by season
    const servicesByMonth = {};
    appointments.forEach(apt => {
      if (!apt.services || !apt.appointment_date) return;
      const month = new Date(apt.appointment_date).getMonth();
      apt.services.forEach(service => {
        const key = service.toLowerCase();
        if (!servicesByMonth[key]) {
          servicesByMonth[key] = Array(12).fill(0);
        }
        servicesByMonth[key][month]++;
      });
    });

    // Ask AI to identify seasonal services for current season
    const prompt = `You are analyzing salon service booking patterns to identify seasonal services for ${currentSeason}.

Current season: ${currentSeason}
Historical booking data: ${JSON.stringify(servicesByMonth, null, 2)}

Identify the TOP 3 services that are most relevant for ${currentSeason} based on:
1. Historical booking patterns (services that peak in this season)
2. Natural seasonal needs (e.g., blonde refresh in spring/summer, deep conditioning in winter, keratin before summer)
3. Client retention opportunity

Return ONLY valid JSON (no markdown):
{
  "relevantServices": [
    {
      "service_name": "Blonde Refresh",
      "service_keyword": "blonde",
      "reason": "Color maintenance peaks in spring",
      "message_template": "Hi {client_name}, it's the perfect time for your {service}{stylist}. Would you like me to reserve this week or next?"
    }
  ]
}`;

    const aiResponse = await base44.integrations.Core.InvokeLLM({
      prompt: prompt,
      response_json_schema: {
        type: "object",
        properties: {
          relevantServices: {
            type: "array",
            items: {
              type: "object",
              properties: {
                service_name: { type: "string" },
                service_keyword: { type: "string" },
                reason: { type: "string" },
                message_template: { type: "string" }
              }
            }
          }
        }
      }
    });

    return aiResponse.relevantServices ? aiResponse : { relevantServices: [] };

  } catch (error) {
    console.error("Seasonal analysis error:", error);
    // Fallback to basic seasonal logic
    return getSeasonalFallback(currentSeason);
  }
}

// Fallback seasonal logic if AI fails
function getSeasonalFallback(season) {
  const fallbacks = {
    spring: [
      {
        service_name: "Blonde Refresh",
        service_keyword: "blonde",
        reason: "Spring color refresh",
        message_template: "Hi {client_name}, it's the perfect time for your {service}{stylist}. Would you like me to reserve this week or next?"
      },
      {
        service_name: "Balayage",
        service_keyword: "balayage",
        reason: "Spring highlights",
        message_template: "Hi {client_name}, ready for a spring refresh? I can book your {service}{stylist} this week."
      }
    ],
    summer: [
      {
        service_name: "Keratin Treatment",
        service_keyword: "keratin",
        reason: "Pre-summer smoothing",
        message_template: "Hi {client_name}, summer's here. Ready to smooth things out{stylist}? I have availability this week."
      },
      {
        service_name: "Color Protection",
        service_keyword: "color",
        reason: "Summer color maintenance",
        message_template: "Hi {client_name}, time to protect your color for summer{stylist}. Would you like me to book you?"
      }
    ],
    fall: [
      {
        service_name: "Deep Conditioning",
        service_keyword: "conditioning",
        reason: "Fall repair after summer",
        message_template: "Hi {client_name}, time for deep repair after summer{stylist}. I have spots available."
      },
      {
        service_name: "Color Refresh",
        service_keyword: "color",
        reason: "Fall color change",
        message_template: "Hi {client_name}, ready for a fall transformation{stylist}? I can secure this week or next."
      }
    ],
    winter: [
      {
        service_name: "Deep Conditioning",
        service_keyword: "conditioning",
        reason: "Winter hydration",
        message_template: "Hi {client_name}, winter's tough on hair. Ready for deep hydration{stylist}?"
      },
      {
        service_name: "Moisture Treatment",
        service_keyword: "treatment",
        reason: "Winter moisture",
        message_template: "Hi {client_name}, your hair needs extra care this season{stylist}. Would you like me to book you?"
      }
    ]
  };

  return { relevantServices: fallbacks[season] || [] };
}