import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Step 1: Generate business identity (voice optimized)
    const identityResponse = await base44.functions.invoke('generateBusinessIdentity', {});
    const identity = identityResponse.data?.profile;

    if (!identity) {
      return Response.json({
        success: false,
        error: 'Failed to generate business identity'
      }, { status: 500 });
    }

    // Step 2: Verify citations across platforms
    const verifyResponse = await base44.functions.invoke('verifyCitations', {});
    const citations = verifyResponse.data || {};

    // Step 3: Get geo SEO context from real conversations
    const geoResponse = await base44.functions.invoke('getGeoSEOContext', {});
    const geoContext = geoResponse.data || {};

    // Step 4: Build voice search optimization profile
    const voiceProfile = {
      business_name: identity.canonical_name,
      pronunciation: identity.pronunciation_guide,
      natural_description: identity.natural_description,
      category: identity.category,
      address: identity.address,
      phone: identity.phone,
      hours: identity.hours,
      services: identity.services_summary,
      landmarks: identity.location_landmarks,
      verified_platforms: citations.verified_platforms || [],
      local_keywords: geoContext.location_keywords || [],
      top_services: geoContext.high_converting_services || [],
      common_questions: geoContext.common_questions || [],
      citation_consistency: citations.consistency_score || 0,
      last_updated: new Date().toISOString()
    };

    // Step 5: Analyze voice search readiness
    const readinessPrompt = `Analyze voice search and local SEO readiness:

Business Profile:
${JSON.stringify(voiceProfile, null, 2)}

Citations Status:
${JSON.stringify(citations, null, 2)}

Evaluate:
1. NAP (Name, Address, Phone) consistency across platforms
2. Voice query optimization (natural language, pronunciation)
3. Local keyword presence and relevance
4. Structured data completeness
5. Landmark-based findability

Return optimization score (0-100) and specific actions needed.`;

    const readiness = await base44.integrations.Core.InvokeLLM({
      prompt: readinessPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          overall_score: { type: "number" },
          voice_search_score: { type: "number" },
          local_seo_score: { type: "number" },
          citation_score: { type: "number" },
          strengths: {
            type: "array",
            items: { type: "string" }
          },
          weaknesses: {
            type: "array",
            items: { type: "string" }
          },
          priority_actions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                action: { type: "string" },
                impact: { type: "string" },
                urgency: { type: "string" }
              }
            }
          }
        }
      }
    });

    return Response.json({
      success: true,
      voice_profile: voiceProfile,
      readiness_analysis: readiness,
      identity_verified: identity.last_verified,
      next_check: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    });

  } catch (error) {
    console.error('Auto rank voice/geo error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});