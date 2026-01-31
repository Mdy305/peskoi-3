import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get recent reviews (last 90 days)
    const reviews = await base44.entities.ReputationEvent.list('-created_date');
    const recentReviews = reviews.filter(r => {
      const reviewDate = new Date(r.review_date || r.created_date);
      const ninetyDaysAgo = new Date();
      ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
      return reviewDate >= ninetyDaysAgo;
    });

    if (recentReviews.length === 0) {
      return Response.json({
        success: false,
        message: 'No reviews to analyze'
      });
    }

    // Compile review summaries
    const reviewSummaries = recentReviews.map(r => ({
      rating: r.rating,
      sentiment: r.sentiment,
      text: r.review_text,
      date: r.review_date || r.created_date
    }));

    // AI trend analysis
    const trendAnalysis = await base44.integrations.Core.InvokeLLM({
      prompt: `Analyze these salon reviews and identify:
1. Most frequently mentioned positive aspects (top 3-5)
2. Most frequently mentioned negative aspects or complaints (top 3-5)
3. Emerging patterns or trends over time
4. Priority areas for improvement with business impact
5. Strengths to maintain and amplify

Reviews data:
${JSON.stringify(reviewSummaries, null, 2)}

Provide actionable insights for a luxury salon owner.`,
      response_json_schema: {
        type: "object",
        properties: {
          top_strengths: {
            type: "array",
            items: {
              type: "object",
              properties: {
                theme: { type: "string" },
                frequency: { type: "string" },
                example: { type: "string" }
              }
            }
          },
          top_concerns: {
            type: "array",
            items: {
              type: "object",
              properties: {
                theme: { type: "string" },
                frequency: { type: "string" },
                impact: { type: "string" },
                example: { type: "string" }
              }
            }
          },
          trends: {
            type: "array",
            items: {
              type: "object",
              properties: {
                pattern: { type: "string" },
                direction: { type: "string" }
              }
            }
          },
          priority_actions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                action: { type: "string" },
                reason: { type: "string" },
                urgency: { type: "string" }
              }
            }
          },
          overall_sentiment_shift: { type: "string" }
        }
      }
    });

    return Response.json({
      success: true,
      reviews_analyzed: recentReviews.length,
      analysis: trendAnalysis,
      analyzed_at: new Date().toISOString()
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});