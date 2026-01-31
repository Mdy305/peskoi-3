import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { review_request_id, client_response, client_name, client_phone, client_email } = await req.json();

    if (!client_response) {
      return Response.json({ error: 'Response required' }, { status: 400 });
    }

    // AI sentiment analysis and theme extraction
    const analysis = await base44.integrations.Core.InvokeLLM({
      prompt: `Analyze this client feedback from a luxury salon visit:

Client Response: "${client_response}"

Analyze for:
1. Sentiment (positive, neutral, negative)
2. Key themes (service quality, staff, pricing, ambiance, results, scheduling, etc.)
3. Specific issues mentioned
4. Whether follow-up is required
5. If positive, what they loved most

Return JSON:`,
      response_json_schema: {
        type: "object",
        properties: {
          sentiment: {
            type: "string",
            enum: ["positive", "neutral", "negative"]
          },
          sentiment_score: {
            type: "number",
            description: "1-10 scale"
          },
          themes: {
            type: "array",
            items: { type: "string" }
          },
          issues: {
            type: "array",
            items: {
              type: "object",
              properties: {
                issue: { type: "string" },
                severity: {
                  type: "string",
                  enum: ["low", "medium", "high", "critical"]
                }
              }
            }
          },
          requires_followup: { type: "boolean" },
          what_they_loved: { type: "string" },
          suggested_action: { type: "string" }
        }
      }
    });

    // Update review request
    if (review_request_id) {
      await base44.asServiceRole.entities.ReviewRequest.update(review_request_id, {
        feedback_text: client_response,
        status: 'completed',
        response_date: new Date().toISOString()
      });
    }

    let ticket = null;
    let thankYouMessage = null;

    // Handle NEGATIVE feedback
    if (analysis.sentiment === 'negative' || analysis.requires_followup) {
      // Create support ticket
      const ticketDescription = `CLIENT FEEDBACK ALERT

Client: ${client_name}
Contact: ${client_phone || client_email}
Sentiment: ${analysis.sentiment} (Score: ${analysis.sentiment_score}/10)

FEEDBACK:
"${client_response}"

IDENTIFIED ISSUES:
${analysis.issues.map(i => `- [${i.severity.toUpperCase()}] ${i.issue}`).join('\n')}

THEMES:
${analysis.themes.join(', ')}

RECOMMENDED ACTION:
${analysis.suggested_action}`;

      // Create ticket entity (or use existing ticket system)
      ticket = await base44.asServiceRole.entities.ServiceRecord.create({
        client_name: client_name,
        client_phone: client_phone,
        service_date: new Date().toISOString().split('T')[0],
        services_provided: ['Feedback Follow-up Required'],
        notes: ticketDescription,
        price: 0
      });

      // Generate personalized apology/resolution message
      const resolutionPrompt = `Generate a sincere, personalized response to negative salon feedback.

Client: ${client_name}
Feedback: "${client_response}"
Issues: ${analysis.issues.map(i => i.issue).join(', ')}

Requirements:
- Genuine empathy and ownership
- Specific acknowledgment of their concern
- Immediate offer to make it right
- Not generic corporate response
- Natural, warm tone
- Offer callback or complimentary service if severe

Return just the message text:`;

      thankYouMessage = await base44.integrations.Core.InvokeLLM({
        prompt: resolutionPrompt
      });

      // Send resolution message
      if (client_email) {
        await base44.integrations.Core.SendEmail({
          to: client_email,
          subject: `We want to make this right`,
          body: thankYouMessage
        });
      }
    }

    // Handle POSITIVE feedback
    if (analysis.sentiment === 'positive' && analysis.sentiment_score >= 7) {
      // Generate personalized thank you
      const thankYouPrompt = `Generate a warm, genuine thank-you message for positive salon feedback.

Client: ${client_name}
Feedback: "${client_response}"
What they loved: ${analysis.what_they_loved}

Requirements:
- Personal, not templated
- Reference what they specifically loved
- Brief (2-3 sentences max)
- Invite them back naturally
- Consider subtle incentive if sentiment score is 9+

Return just the message text:`;

      thankYouMessage = await base44.integrations.Core.InvokeLLM({
        prompt: thankYouPrompt
      });

      // For high satisfaction (9+), consider small incentive
      if (analysis.sentiment_score >= 9) {
        thankYouMessage += "\n\nAs a thank you, we'd love to offer you 20% off your next visit. Just mention this when you book.";
      }

      // Send thank you
      if (client_email) {
        await base44.integrations.Core.SendEmail({
          to: client_email,
          subject: 'Thank you! 💛',
          body: thankYouMessage
        });
      }

      // If extremely positive, request public review
      if (analysis.sentiment_score >= 9 && review_request_id) {
        await base44.asServiceRole.entities.ReviewRequest.update(review_request_id, {
          request_type: 'public_review',
          platform: 'google'
        });

        const reviewRequestMsg = `\n\nP.S. Would you mind sharing your experience on Google? It would mean the world to us: [Review Link]`;
        
        if (client_email) {
          await base44.integrations.Core.SendEmail({
            to: client_email,
            subject: 'One small favor?',
            body: `Hi ${client_name},\n\nSince you had such a great experience, would you mind leaving us a quick Google review? It takes 30 seconds and helps other clients find us.\n\nThank you! 💛`
          });
        }
      }
    }

    return Response.json({
      analysis: {
        sentiment: analysis.sentiment,
        score: analysis.sentiment_score,
        themes: analysis.themes,
        requires_followup: analysis.requires_followup
      },
      actions_taken: {
        ticket_created: ticket !== null,
        ticket_id: ticket?.id || null,
        thank_you_sent: thankYouMessage !== null,
        public_review_requested: analysis.sentiment_score >= 9
      },
      message_sent: thankYouMessage
    });

  } catch (error) {
    console.error('Process feedback error:', error);
    return Response.json(
      { error: error.message || 'Failed to process feedback' },
      { status: 500 }
    );
  }
});