import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get completed appointments from last 48 hours
    const appointments = await base44.asServiceRole.entities.Appointment.filter({
      status: 'completed'
    });

    // Get existing product recommendations
    const existingRecommendations = await base44.asServiceRole.entities.ProductRecommendation.list();

    // Build client block map
    const clientBlocks = {};
    existingRecommendations.forEach(rec => {
      const key = rec.client_phone || rec.client_email || rec.client_name;
      if (!clientBlocks[key]) {
        clientBlocks[key] = { ignore_count: 0, next_allowed: null };
      }
      if (rec.status === 'ignored') {
        clientBlocks[key].ignore_count++;
      }
      if (rec.next_recommendation_allowed) {
        clientBlocks[key].next_allowed = rec.next_recommendation_allowed;
      }
    });

    const now = new Date();
    const recommendations = [];
    const alreadyRecommended = new Set(existingRecommendations.map(r => r.appointment_id));

    for (const apt of appointments) {
      // Skip if already recommended
      if (alreadyRecommended.has(apt.id)) continue;

      // Skip if no services
      if (!apt.services || apt.services.length === 0) continue;

      const aptDate = new Date(apt.appointment_date);
      const hoursSinceService = (now - aptDate) / (1000 * 60 * 60);

      // Determine wait time based on service
      const primaryService = apt.services[0].toLowerCase();
      let waitHours = 6; // Default for short services

      if (primaryService.includes('color') || 
          primaryService.includes('balayage') ||
          primaryService.includes('highlights') ||
          primaryService.includes('keratin') ||
          primaryService.includes('treatment') ||
          primaryService.includes('extensions')) {
        waitHours = 18; // Longer services
      }

      // Skip if too soon
      if (hoursSinceService < waitHours) continue;

      // Skip if too old (more than 48 hours)
      if (hoursSinceService > 48) continue;

      // Check client block status
      const key = apt.client_phone || apt.client_email || apt.client_name;
      const block = clientBlocks[key];

      if (block?.ignore_count >= 2) continue;
      if (block?.next_allowed && new Date(block.next_allowed) > now) continue;

      // AI-powered product recommendation
      const prompt = `You are SALON CONCIERGE™ Product Intelligence.

A client just completed this service:
- Service: ${apt.services.join(', ')}
- Duration: ${apt.duration_minutes} minutes
- Notes: ${apt.notes || 'none'}

Based on this service, recommend 1-2 products that would help maintain results at home.

Rules:
- Maximum 2 products (1 primary, 1 optional secondary)
- Must be directly related to the service
- Never promotional or salesy
- Expert, helpful tone
- Specific benefit for their service

Return ONLY valid JSON (no markdown):
{
  "products": [
    {
      "name": "Product name",
      "reason": "Why this product helps maintain their specific service result",
      "priority": "primary or secondary"
    }
  ],
  "message": "Personal, helpful message to send (2-3 sentences max, expert tone, mention their specific service)"
}`;

      try {
        const aiResponse = await base44.integrations.Core.InvokeLLM({
          prompt: prompt,
          response_json_schema: {
            type: "object",
            properties: {
              products: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    reason: { type: "string" },
                    priority: { type: "string" }
                  }
                }
              },
              message: { type: "string" }
            }
          }
        });

        if (aiResponse.products && aiResponse.products.length > 0) {
          // Determine best channel
          let channel = 'sms';
          if (apt.client_phone) {
            channel = 'whatsapp'; // Prefer WhatsApp if phone exists
          } else if (apt.client_email) {
            channel = 'email';
          }

          const sendTime = new Date(now.getTime() + (1000 * 60 * 30)); // Send in 30 minutes

          recommendations.push({
            appointment_id: apt.id,
            client_name: apt.client_name,
            client_phone: apt.client_phone || null,
            client_email: apt.client_email || null,
            service_completed: apt.services[0],
            products_recommended: aiResponse.products,
            message_sent: aiResponse.message,
            channel: channel,
            send_time: sendTime.toISOString(),
            status: 'pending',
            previous_ignore_count: block?.ignore_count || 0
          });
        }
      } catch (error) {
        console.error(`Failed to generate recommendation for appointment ${apt.id}:`, error);
      }
    }

    // Create recommendations in database
    for (const rec of recommendations) {
      await base44.asServiceRole.entities.ProductRecommendation.create(rec);
    }

    return Response.json({
      recommendations_created: recommendations.length,
      recommendations: recommendations
    });

  } catch (error) {
    console.error('Product recommendation analysis error:', error);
    return Response.json(
      { error: error.message || 'Failed to analyze recommendations' },
      { status: 500 }
    );
  }
});