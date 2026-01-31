import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

/**
 * Daily Retention Scheduler
 * 
 * Automates:
 * 1. Sending approved retention campaigns (scheduled status)
 * 2. Tracking campaign outcomes (client responses)
 * 
 * Trigger via external cron: curl -X POST https://[your-domain]/api/functions/dailyRetentionScheduler
 * Recommended: Daily at 9 AM local time
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const executionLog = {
      timestamp: new Date().toISOString(),
      campaigns_sent: 0,
      outcomes_tracked: 0,
      errors: []
    };

    // 1. Execute scheduled retention campaigns
    try {
      const campaignResult = await base44.asServiceRole.functions.invoke('executeRetentionCampaigns', {});
      executionLog.campaigns_sent = campaignResult.data?.executed || 0;
    } catch (error) {
      executionLog.errors.push(`Campaign execution failed: ${error.message}`);
    }

    // 2. Track retention outcomes
    try {
      const outcomeResult = await base44.asServiceRole.functions.invoke('trackRetentionOutcome', {});
      executionLog.outcomes_tracked = outcomeResult.data?.tracked || 0;
    } catch (error) {
      executionLog.errors.push(`Outcome tracking failed: ${error.message}`);
    }

    // 3. Log execution for audit
    await base44.asServiceRole.entities.ConversationInsight.create({
      merchant_id: 'system',
      feature_used: 'daily_retention_scheduler',
      input_summary: 'Automated daily execution',
      ai_recommendation: JSON.stringify(executionLog),
      human_approved: true,
      execution_outcome: executionLog.errors.length > 0 ? 'partial' : 'success',
      logged_at: executionLog.timestamp
    });

    return Response.json({
      success: true,
      execution_log: executionLog,
      next_run: 'Set via external cron (recommended: daily 9 AM)'
    });

  } catch (error) {
    console.error('Scheduler error:', error);
    return Response.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
});