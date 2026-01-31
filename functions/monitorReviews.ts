import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get business data
    const businesses = await base44.entities.Business.filter({
      created_by: user.email
    });

    if (!businesses || businesses.length === 0) {
      return Response.json({
        success: false,
        error: 'No business configured'
      }, { status: 400 });
    }

    const business = businesses[0];
    const businessName = business.business_name;

    if (!businessName) {
      return Response.json({
        success: false,
        error: 'Business name not set'
      }, { status: 400 });
    }

    // Scan for reviews using LLM with internet context
    const scanPrompt = `Search for recent online reviews for "${businessName}".
    
Look for:
- Google reviews
- Yelp reviews
- Facebook reviews

Extract ONLY reviews from the last 7 days.

Return valid JSON:
{
  "reviews": [
    {
      "platform": "google|yelp|facebook",
      "reviewer_name": "Name",
      "review_text": "Review content",
      "rating": 1-5,
      "review_date": "YYYY-MM-DD",
      "review_url": "url if available"
    }
  ]
}

If no recent reviews found, return: {"reviews": []}`;

    const reviewsData = await base44.integrations.Core.InvokeLLM({
      prompt: scanPrompt,
      add_context_from_internet: true,
      response_json_schema: {
        type: "object",
        properties: {
          reviews: {
            type: "array",
            items: {
              type: "object",
              properties: {
                platform: { type: "string" },
                reviewer_name: { type: "string" },
                review_text: { type: "string" },
                rating: { type: "number" },
                review_date: { type: "string" },
                review_url: { type: "string" }
              }
            }
          }
        }
      }
    });

    const reviews = reviewsData.reviews || [];

    if (reviews.length === 0) {
      return Response.json({
        success: true,
        message: 'No new reviews found',
        reviews_processed: 0
      });
    }

    // Process each review
    const processedEvents = [];

    for (const review of reviews) {
      // Check if already processed
      const existing = await base44.entities.ReputationEvent.filter({
        review_text: review.review_text,
        created_by: user.email
      });

      if (existing.length > 0) {
        continue; // Skip duplicates
      }

      // Analyze sentiment
      const sentimentPrompt = `Analyze this review sentiment:

Rating: ${review.rating}/5
Review: "${review.review_text}"

Classify as: positive, neutral, or negative

Consider:
- Rating 4-5 + positive language = positive
- Rating 1-2 or harsh language = negative
- Everything else = neutral

Return: {"sentiment": "positive|neutral|negative"}`;

      const sentimentAnalysis = await base44.integrations.Core.InvokeLLM({
        prompt: sentimentPrompt,
        response_json_schema: {
          type: "object",
          properties: {
            sentiment: { type: "string" }
          }
        }
      });

      const sentiment = sentimentAnalysis.sentiment;

      // Handle based on sentiment
      let requiresAttention = false;
      let thankYouMessage = null;

      if (sentiment === 'negative') {
        // Flag for attention
        requiresAttention = true;
      } else if (sentiment === 'positive' && review.rating >= 4) {
        // Generate personalized thank you
        const thankYouPrompt = `Generate a warm, personal thank-you message for this review:

Reviewer: ${review.reviewer_name}
Rating: ${review.rating}/5
Review: "${review.review_text}"

Business Brand: ${business.brand_dna ? JSON.stringify(business.brand_dna.tone) : 'luxury salon'}

Create a 2-3 sentence response that:
- Feels genuine and personal
- References something specific from their review
- Matches the brand's voice
- Does not sound automated

Do NOT include salutation or signature.`;

        thankYouMessage = await base44.integrations.Core.InvokeLLM({
          prompt: thankYouPrompt
        });
      }

      // Log event
      const event = await base44.asServiceRole.entities.ReputationEvent.create({
        business_name: businessName,
        platform: review.platform,
        reviewer_name: review.reviewer_name,
        review_text: review.review_text,
        rating: review.rating,
        sentiment: sentiment,
        review_date: review.review_date,
        requires_attention: requiresAttention,
        thank_you_message: thankYouMessage,
        thank_you_sent: false,
        status: 'new',
        review_url: review.review_url || null
      });

      processedEvents.push(event);
    }

    return Response.json({
      success: true,
      reviews_processed: processedEvents.length,
      flagged_for_attention: processedEvents.filter(e => e.requires_attention).length,
      thank_yous_generated: processedEvents.filter(e => e.thank_you_message).length
    });

  } catch (error) {
    console.error('Monitor reviews error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});