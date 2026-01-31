import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { square_customer_id, action, intent_data, channel, drop_reason } = await req.json();

    if (!square_customer_id || !action) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Get active Square connection
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const merchant_id = connections[0].merchant_id;

    // Find existing intent or create new
    const existingIntents = await base44.entities.CustomerIntent.filter({
      merchant_id,
      square_customer_id,
      state: { $nin: ['BOOKED', 'DROPPED_INTENT'] }
    }, '-last_interaction', 1);

    let intent = existingIntents[0];

    // State transition logic
    const now = new Date().toISOString();
    
    switch (action) {
      case 'start_discovery':
        if (!intent || intent.state === 'DROPPED_INTENT') {
          intent = await base44.entities.CustomerIntent.create({
            merchant_id,
            square_customer_id,
            state: 'DISCOVERY',
            channel: channel || 'web',
            last_interaction: now,
            state_entered_at: now,
            intent_data: intent_data || {}
          });
        } else {
          // Update existing
          await base44.entities.CustomerIntent.update(intent.id, {
            last_interaction: now,
            intent_data: { ...intent.intent_data, ...intent_data }
          });
        }
        break;

      case 'select_service':
        if (intent) {
          await base44.entities.CustomerIntent.update(intent.id, {
            previous_state: intent.state,
            state: 'SERVICE_SELECTION',
            state_entered_at: now,
            last_interaction: now,
            intent_data: { ...intent.intent_data, ...intent_data }
          });
        }
        break;

      case 'check_availability':
        if (intent) {
          await base44.entities.CustomerIntent.update(intent.id, {
            previous_state: intent.state,
            state: 'AVAILABILITY_CHECK',
            state_entered_at: now,
            last_interaction: now,
            intent_data: { ...intent.intent_data, ...intent_data }
          });
        }
        break;

      case 'confirm_booking':
        if (intent) {
          await base44.entities.CustomerIntent.update(intent.id, {
            previous_state: intent.state,
            state: 'BOOKED',
            state_entered_at: now,
            last_interaction: now,
            intent_data: { ...intent.intent_data, ...intent_data }
          });
        }
        break;

      case 'drop_intent':
        if (intent) {
          await base44.entities.CustomerIntent.update(intent.id, {
            previous_state: intent.state,
            state: 'DROPPED_INTENT',
            state_entered_at: now,
            last_interaction: now,
            drop_reason: drop_reason || 'user_cancelled'
          });
        }
        break;

      case 'schedule_follow_up':
        if (intent && intent.state === 'DROPPED_INTENT') {
          const followUpTime = new Date();
          followUpTime.setHours(followUpTime.getHours() + 24); // 24 hours later
          
          await base44.entities.CustomerIntent.update(intent.id, {
            state: 'FOLLOW_UP_SENT',
            state_entered_at: now,
            follow_up_scheduled: followUpTime.toISOString()
          });
        }
        break;

      case 'update_interaction':
        if (intent) {
          await base44.entities.CustomerIntent.update(intent.id, {
            last_interaction: now,
            intent_data: { ...intent.intent_data, ...intent_data }
          });
        }
        break;

      default:
        return Response.json({ error: 'Invalid action' }, { status: 400 });
    }

    // Fetch updated intent
    const updatedIntents = await base44.entities.CustomerIntent.filter({
      merchant_id,
      square_customer_id
    }, '-last_interaction', 1);

    return Response.json({
      intent: updatedIntents[0],
      message: `State updated: ${action}`
    });

  } catch (error) {
    console.error('Intent management error:', error);
    return Response.json({ 
      error: error.message 
    }, { status: 500 });
  }
});