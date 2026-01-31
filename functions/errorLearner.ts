import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Analyze error patterns
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    
    const recentErrors = await base44.asServiceRole.entities.ErrorLog.filter({
      timestamp: { $gte: last24h }
    }, '-timestamp', 1000);

    // Group by code
    const patterns = {};
    recentErrors.forEach(err => {
      if (!patterns[err.code]) {
        patterns[err.code] = {
          code: err.code,
          category: err.category,
          count: 0,
          success_rate: 0,
          successful_recoveries: 0,
          failed_recoveries: 0,
          common_contexts: []
        };
      }
      
      patterns[err.code].count++;
      if (err.recovery_success) {
        patterns[err.code].successful_recoveries++;
      } else {
        patterns[err.code].failed_recoveries++;
      }
    });

    // Calculate success rates
    Object.values(patterns).forEach(pattern => {
      const total = pattern.successful_recoveries + pattern.failed_recoveries;
      pattern.success_rate = total > 0 
        ? (pattern.successful_recoveries / total * 100).toFixed(1)
        : 0;
    });

    // Identify critical patterns
    const critical = Object.values(patterns).filter(p => 
      p.count > 5 && parseFloat(p.success_rate) < 50
    );

    // Generate recommendations
    const recommendations = critical.map(pattern => {
      if (pattern.code === 'AUTH_REDIRECT_URI_MISMATCH' && pattern.count > 2) {
        return {
          issue: pattern.code,
          recommendation: 'Lock redirect_uri configuration after successful connection',
          priority: 'high',
          auto_fix: 'prevent_drift'
        };
      }

      if (pattern.code === 'SQUARE_RATE_LIMIT' && pattern.count > 10) {
        return {
          issue: pattern.code,
          recommendation: 'Implement request batching or increase cache TTL',
          priority: 'high',
          auto_fix: 'batch_requests'
        };
      }

      if (pattern.code === 'STATE_LOST') {
        return {
          issue: pattern.code,
          recommendation: 'Increase state persistence frequency',
          priority: 'medium',
          auto_fix: 'persist_every_turn'
        };
      }

      return {
        issue: pattern.code,
        recommendation: 'Monitor and review',
        priority: 'low'
      };
    });

    return Response.json({
      success: true,
      analysis_period: '24h',
      total_errors: recentErrors.length,
      unique_patterns: Object.keys(patterns).length,
      patterns: Object.values(patterns),
      critical_patterns: critical,
      recommendations
    });

  } catch (error) {
    console.error('Error learner failed:', error);
    return Response.json({ 
      error: error.message 
    }, { status: 500 });
  }
});