import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    // Run as service role for automated job
    const now = new Date();
    const timeoutThreshold = new Date(now.getTime() - (30 * 60 * 1000)); // 30 minutes ago

    // Find intents that are stuck in progress states
    const stuckIntents = await base44.asServiceRole.entities.CustomerIntent.filter({
      state: { $in: ['SERVICE_SELECTION', 'AVAILABILITY_CHECK'] },
      last_interaction: { $lt: timeoutThreshold.toISOString() }
    });

    const results = [];

    for (const intent of stuckIntents) {
      // Mark as dropped due to timeout
      await base44.asServiceRole.entities.CustomerIntent.update(intent.id, {
        previous_state: intent.state,
        state: 'DROPPED_INTENT',
        state_entered_at: now.toISOString(),
        drop_reason: 'timeout_30min'
      });

      results.push({
        customer_id: intent.square_customer_id,
        previous_state: intent.state,
        intent_data: intent.intent_data
      });
    }

    return Response.json({
      detected: results.length,
      intents: results,
      message: `Marked ${results.length} intents as dropped`
    });

  } catch (error) {
    console.error('Detect dropped intents error:', error);
    return Response.json({ 
      error: error.message 
    }, { status: 500 });
  }
});