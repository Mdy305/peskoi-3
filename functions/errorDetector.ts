import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { error, context, origin } = await req.json();

    // Classify error
    const classification = classifyError(error, context);
    
    // Determine action based on confidence
    const action = determineAction(classification);
    
    // Execute recovery
    const recovery = await executeRecovery(base44, classification, action, context);
    
    // Log for learning
    await logError(base44, classification, action, recovery);
    
    return Response.json({
      error_id: classification.error_id,
      severity: classification.severity,
      action: action,
      recovery: recovery,
      user_message: recovery.user_message || null
    });

  } catch (error) {
    console.error('Error detector failed:', error);
    return Response.json({ 
      error: 'Error detection failed',
      fallback: 'log_only' 
    }, { status: 500 });
  }
});

function classifyError(error, context) {
  const timestamp = new Date().toISOString();
  const error_id = crypto.randomUUID();
  
  // OAuth errors
  if (error.message?.includes('redirect_uri') || error.message?.includes('oauth')) {
    return {
      error_id,
      timestamp,
      category: 'AUTH_OAUTH',
      code: 'AUTH_REDIRECT_URI_MISMATCH',
      severity: 'S2',
      origin: 'backend',
      user_impact: 'blocked',
      auto_fixable: 'no',
      confidence_score: 0.9,
      root_cause: detectOAuthCause(error),
      context
    };
  }
  
  // Square API errors
  if (error.status === 429 || error.message?.includes('rate limit')) {
    return {
      error_id,
      timestamp,
      category: 'SQUARE_API',
      code: 'SQUARE_RATE_LIMIT',
      severity: 'S1',
      origin: 'square',
      user_impact: 'degraded',
      auto_fixable: 'yes',
      confidence_score: 0.95,
      root_cause: 'rate_limit_exceeded',
      context
    };
  }

  if (error.status === 409 || error.message?.includes('conflict') || error.message?.includes('no longer available')) {
    return {
      error_id,
      timestamp,
      category: 'SQUARE_API',
      code: 'INVALID_APPOINTMENT_STATE',
      severity: 'S2',
      origin: 'square',
      user_impact: 'blocked',
      auto_fixable: 'yes',
      confidence_score: 0.85,
      root_cause: 'booking_conflict',
      context
    };
  }

  // Conversation state errors
  if (error.message?.includes('state') || error.message?.includes('context')) {
    return {
      error_id,
      timestamp,
      category: 'CONVERSATION_AI',
      code: 'STATE_LOST',
      severity: 'S2',
      origin: 'backend',
      user_impact: 'degraded',
      auto_fixable: 'yes',
      confidence_score: 0.8,
      root_cause: 'state_persistence_failure',
      context
    };
  }

  // Messaging errors
  if (error.message?.includes('sms') || error.message?.includes('twilio')) {
    return {
      error_id,
      timestamp,
      category: 'MESSAGING',
      code: 'DELIVERY_FAILED',
      severity: 'S2',
      origin: 'external',
      user_impact: 'degraded',
      auto_fixable: 'yes',
      confidence_score: 0.75,
      root_cause: 'delivery_failure',
      context
    };
  }

  // Default classification
  return {
    error_id,
    timestamp,
    category: 'UI_UX',
    code: 'UNKNOWN',
    severity: 'S3',
    origin: context?.origin || 'unknown',
    user_impact: 'degraded',
    auto_fixable: 'no',
    confidence_score: 0.3,
    root_cause: 'unclassified',
    context
  };
}

function detectOAuthCause(error) {
  const msg = error.message?.toLowerCase() || '';
  
  if (msg.includes('trailing slash')) return 'trailing_slash_mismatch';
  if (msg.includes('sandbox') || msg.includes('production')) return 'sandbox_prod_mismatch';
  if (msg.includes('encoded')) return 'double_url_encoding';
  
  return 'callback_url_drift';
}

function determineAction(classification) {
  const { confidence_score, severity, auto_fixable } = classification;

  if (severity === 'S4') {
    return 'block_and_explain';
  }

  if (auto_fixable === 'no') {
    return 'suggest_fix';
  }

  if (confidence_score >= 0.85) {
    return 'auto_fix_silent';
  }

  if (confidence_score >= 0.6) {
    return 'auto_fix_and_log';
  }

  return 'suggest_fix';
}

async function executeRecovery(base44, classification, action, context) {
  const { category, code } = classification;

  // SQUARE_RATE_LIMIT
  if (code === 'SQUARE_RATE_LIMIT') {
    return {
      strategy: 'exponential_backoff',
      queued: true,
      retry_after: 60,
      user_message: null // Silent recovery
    };
  }

  // INVALID_APPOINTMENT_STATE
  if (code === 'INVALID_APPOINTMENT_STATE') {
    // Fetch next available slots
    try {
      const nextSlots = await base44.asServiceRole.functions.invoke('squareGetAvailability', {
        service_variation_id: context?.service_variation_id,
        date: context?.date || new Date().toISOString().split('T')[0]
      });

      return {
        strategy: 'propose_alternative',
        alternatives: nextSlots.data?.availabilities?.slice(0, 3) || [],
        user_message: 'That time is no longer available. Here are similar options.'
      };
    } catch {
      return {
        strategy: 'graceful_failure',
        user_message: 'Unable to complete booking. Please try selecting a different time.'
      };
    }
  }

  // AUTH_REDIRECT_URI_MISMATCH
  if (code === 'AUTH_REDIRECT_URI_MISMATCH') {
    return {
      strategy: 'guided_reconnect',
      steps: [
        'Verify SQUARE_REDIRECT_URI matches callback URL',
        'Check Square Dashboard settings',
        'Ensure no trailing slashes'
      ],
      user_message: 'Connection needs configuration. Please review Square OAuth settings.',
      cta: 'Retry Connection'
    };
  }

  // STATE_LOST
  if (code === 'STATE_LOST') {
    // Attempt to rehydrate state
    const rehydrated = await rehydrateConversationState(base44, context);
    return {
      strategy: 'state_recovery',
      recovered: rehydrated.success,
      user_message: rehydrated.success ? null : 'Let\'s start fresh. What can I help you with?'
    };
  }

  // DELIVERY_FAILED
  if (code === 'DELIVERY_FAILED') {
    return {
      strategy: 'fallback_channel',
      fallback: 'email',
      retry: true,
      user_message: null
    };
  }

  // Default recovery
  return {
    strategy: 'log_and_monitor',
    user_message: action === 'suggest_fix' ? 'Something went wrong. Please try again.' : null
  };
}

async function rehydrateConversationState(base44, context) {
  try {
    if (!context?.customer_id) return { success: false };

    // Fetch recent messages
    const messages = await base44.asServiceRole.entities.ConversationMessage.filter({
      square_customer_id: context.customer_id
    }, '-sent_at', 10);

    // Fetch current intent
    const intents = await base44.asServiceRole.entities.CustomerIntent.filter({
      square_customer_id: context.customer_id,
      state: { $ne: 'BOOKED' }
    }, '-updated_date', 1);

    return {
      success: true,
      messages,
      current_intent: intents[0] || null
    };
  } catch {
    return { success: false };
  }
}

async function logError(base44, classification, action, recovery) {
  try {
    // Store in error log for learning
    await base44.asServiceRole.entities.create('ErrorLog', {
      error_id: classification.error_id,
      timestamp: classification.timestamp,
      category: classification.category,
      code: classification.code,
      severity: classification.severity,
      origin: classification.origin,
      user_impact: classification.user_impact,
      auto_fixable: classification.auto_fixable,
      confidence_score: classification.confidence_score,
      root_cause: classification.root_cause,
      action_taken: action,
      recovery_strategy: recovery.strategy,
      recovery_success: recovery.recovered !== false,
      context: classification.context
    });
  } catch (logError) {
    console.error('Failed to log error:', logError);
  }
}