import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { review_text, rating, reviewer_name, platform } = await req.json();

    // AI sentiment analysis
    const sentimentAnalysis = await base44.integrations.Core.InvokeLLM({
      prompt: `Analyze this ${rating}-star review and provide:
1. Sentiment: positive, neutral, or negative
2. Key themes mentioned (service quality, staff, cleanliness, pricing, ambiance, etc.)
3. Specific issues if negative
4. Specific praise if positive

Review: "${review_text}"`,
      response_json_schema: {
        type: "object",
        properties: {
          sentiment: { type: "string", enum: ["positive", "neutral", "negative"] },
          themes: { type: "array", items: { type: "string" } },
          issues: { type: "array", items: { type: "string" } },
          praise_points: { type: "array", items: { type: "string" } },
          requires_attention: { type: "boolean" }
        }
      }
    });

    // Draft personalized response
    const responseData = await base44.integrations.Core.InvokeLLM({
      prompt: `Draft a professional, personalized response to this review.

Reviewer: ${reviewer_name}
Rating: ${rating}★
Platform: ${platform}
Review: "${review_text}"

Guidelines:
- For positive reviews: Express gratitude, mention specific details they praised, invite them back
- For negative reviews: Apologize sincerely, acknowledge specific concerns, offer to make it right
- Keep it warm, professional, and under 100 words
- Use the salon's luxury brand voice
- Don't be generic`,
      response_json_schema: {
        type: "object",
        properties: {
          draft_response: { type: "string" },
          tone: { type: "string" },
          key_points_addressed: { type: "array", items: { type: "string" } }
        }
      }
    });

    return Response.json({
      sentiment: sentimentAnalysis.sentiment,
      themes: sentimentAnalysis.themes || [],
      issues: sentimentAnalysis.issues || [],
      praise_points: sentimentAnalysis.praise_points || [],
      requires_attention: sentimentAnalysis.requires_attention,
      draft_response: responseData.draft_response,
      response_tone: responseData.tone,
      key_points_addressed: responseData.key_points_addressed || []
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});