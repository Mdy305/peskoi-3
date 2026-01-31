import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

/**
 * AI Decision Logging for Compliance
 * 
 * Logs all AI recommendations before human approval.
 * Required for marketplace compliance and legal protection.
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const {
      feature,
      ai_model,
      input_context,
      ai_output,
      user_approved = false,
      user_edited = false,
      final_action = null,
      outcome_status = 'pending'
    } = await req.json();

    // Log AI decision
    const log = await base44.asServiceRole.entities.ConversationInsight.create({
      merchant_id: input_context?.merchant_id || 'system',
      feature_used: feature,
      input_summary: JSON.stringify(input_context),
      ai_recommendation: JSON.stringify({
        model: ai_model,
        output: ai_output,
        timestamp: new Date().toISOString()
      }),
      human_approved: user_approved,
      human_edited: user_edited,
      execution_outcome: outcome_status,
      logged_at: new Date().toISOString()
    });

    return Response.json({
      success: true,
      log_id: log.id,
      compliance_status: 'logged'
    });

  } catch (error) {
    console.error('AI logging error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});