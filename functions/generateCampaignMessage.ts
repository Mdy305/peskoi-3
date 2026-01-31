import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { client_profile, campaign_context, brand_voice } = await req.json();

    if (!client_profile || !campaign_context) {
      return Response.json({ error: 'client_profile and campaign_context required' }, { status: 400 });
    }

    // Generate personalized message using AI
    const message = await base44.integrations.Core.InvokeLLM({
      prompt: `You are Sofia, the luxury concierge at Maison Mi Amore. Generate a personalized ${campaign_context.channel} message.

Client profile:
${JSON.stringify(client_profile, null, 2)}

Campaign context:
- Type: ${campaign_context.campaign_type}
- Offer: ${campaign_context.offer_details || 'None'}
- Goal: ${campaign_context.goal}

Brand voice: ${brand_voice || 'Warm, confident, luxury hospitality. Short sentences. Natural. Never pushy.'}

Rules:
- Keep it short (1-2 sentences max)
- Be personal (use their name, reference their history)
- Be valuable (give them something meaningful, not spam)
- Be clear (specific offer or benefit)
- Natural tone (human, conversational)
- No emojis if SMS, subtle if email

Generate ONLY the message text, nothing else.`,
      response_json_schema: {
        type: "object",
        properties: {
          message: { type: "string" },
          subject: { type: "string" }
        }
      }
    });

    return Response.json({
      success: true,
      message: message.message,
      subject: message.subject || null
    });

  } catch (error) {
    return Response.json({ success: false, error: error.message }, { status: 500 });
  }
});