import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { website_url } = await req.json();

    if (!website_url) {
      return Response.json({ error: 'website_url required' }, { status: 400 });
    }

    // Fetch website content
    const websiteResponse = await fetch(website_url);
    if (!websiteResponse.ok) {
      return Response.json({ error: 'Failed to fetch website' }, { status: 400 });
    }

    const html = await websiteResponse.text();

    // Use LLM to analyze brand DNA
    const brandDNA = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are analyzing a salon's website to understand their brand DNA. Extract the following from the website content:

Website Content:
${html.slice(0, 15000)}

Return a concise brand profile in this exact JSON format:
{
  "tone": "One word: luxury, minimal, clinical, creative, editorial, or modern",
  "voice_style": "Two words describing communication style (e.g., calm confident, warm professional, bold creative)",
  "service_positioning": "One sentence about how they position their services",
  "price_tier": "One word: premium, mid-tier, or accessible",
  "key_phrases": ["3-5 short phrases they actually use on their site"],
  "communication_pattern": "One sentence about how they speak to clients"
}

Be precise. Extract actual language patterns, not assumptions.`,
      response_json_schema: {
        type: "object",
        properties: {
          tone: { type: "string" },
          voice_style: { type: "string" },
          service_positioning: { type: "string" },
          price_tier: { type: "string" },
          key_phrases: { 
            type: "array",
            items: { type: "string" }
          },
          communication_pattern: { type: "string" }
        }
      }
    });

    // Store in Business entity
    const businesses = await base44.asServiceRole.entities.Business.filter({
      created_by: user.email
    });

    if (businesses.length === 0) {
      return Response.json({ error: 'No business found' }, { status: 400 });
    }

    await base44.asServiceRole.entities.Business.update(businesses[0].id, {
      brand_dna: brandDNA,
      website_url: website_url,
      brand_analyzed_at: new Date().toISOString()
    });

    return Response.json({
      success: true,
      brand_dna: brandDNA
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});