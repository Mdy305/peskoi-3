import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (user?.role !== 'admin') {
      return Response.json({ error: 'Forbidden: Admin access required' }, { status: 403 });
    }

    const businesses = await base44.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ error: 'No business configured' }, { status: 400 });
    }
    const business = businesses[0];

    // Fetch all client memories
    const memories = await base44.entities.ClientMemory.filter({
      merchant_id: business.merchant_id
    });

    const outreachOpportunities = [];

    for (const memory of memories) {
      // Check last interaction date
      const lastInteraction = memory.interaction_summary?.last_interaction;
      if (!lastInteraction) continue;

      const daysSinceLastInteraction = Math.floor(
        (Date.now() - new Date(lastInteraction).getTime()) / (1000 * 60 * 60 * 24)
      );

      // Trigger 1: Regular clients who haven't booked in 45+ days
      if (daysSinceLastInteraction >= 45 && memory.behavior_pattern === 'repeat_client') {
        const preferredService = memory.preferences?.preferred_services?.[0] || 'appointment';
        outreachOpportunities.push({
          client_id: memory.client_id,
          client_name: memory.client_name,
          trigger: 'overdue_rebook',
          days_since: daysSinceLastInteraction,
          message: `Hi! It's been a while. Would you like to book your usual ${preferredService}?`,
          priority: 'medium'
        });
      }

      // Trigger 2: VIP clients who haven't booked in 30+ days
      if (daysSinceLastInteraction >= 30 && memory.behavior_pattern === 'vip') {
        outreachOpportunities.push({
          client_id: memory.client_id,
          client_name: memory.client_name,
          trigger: 'vip_touch',
          days_since: daysSinceLastInteraction,
          message: `Hello! We'd love to welcome you back. When would work for your next visit?`,
          priority: 'high'
        });
      }

      // Trigger 3: Clients who showed intent but didn't book
      const recentFrustration = memory.emotional_history?.some(e => 
        e.emotion === 'frustrated' && !e.resolved && 
        new Date(e.date) > new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      );

      if (recentFrustration && daysSinceLastInteraction <= 7) {
        outreachOpportunities.push({
          client_id: memory.client_id,
          client_name: memory.client_name,
          trigger: 'intent_no_book',
          days_since: daysSinceLastInteraction,
          message: `Hi! I wanted to follow up on your recent inquiry. Can I help you book?`,
          priority: 'high'
        });
      }
    }

    // Sort by priority and days since last interaction
    outreachOpportunities.sort((a, b) => {
      if (a.priority === 'high' && b.priority !== 'high') return -1;
      if (a.priority !== 'high' && b.priority === 'high') return 1;
      return b.days_since - a.days_since;
    });

    // Log analysis
    await base44.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'lola_message_sent',
      actor: 'LOLA',
      actor_role: 'ai',
      trigger: 'proactive_analysis',
      parameters: { opportunities_found: outreachOpportunities.length },
      outcome: 'success',
      timestamp: new Date().toISOString()
    });

    return Response.json({
      success: true,
      opportunities: outreachOpportunities.slice(0, 10), // Top 10 only
      total_analyzed: memories.length
    });

  } catch (error) {
    console.error('Proactive outreach error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});