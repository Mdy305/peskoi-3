import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { customer_id, service_id, team_member_id, preferred_date } = await req.json();

    // Fetch customer history
    const customerProfile = await base44.entities.CustomerProfile.filter({
      merchant_id: user.square_merchant_id,
      square_customer_id: customer_id
    });

    const profile = customerProfile[0] || {};
    const preferences = profile.preferences || {};

    // Get availability from Square
    const availabilityRes = await base44.functions.invoke('squareGetAvailability', {
      service_id,
      team_member_id,
      start_date: preferred_date || new Date().toISOString().split('T')[0]
    });

    if (!availabilityRes.data.slots || availabilityRes.data.slots.length === 0) {
      return Response.json({
        suggestions: [],
        reasoning: 'No availability found for requested criteria'
      });
    }

    const slots = availabilityRes.data.slots;

    // AI analysis using InvokeLLM
    const analysisRes = await base44.integrations.Core.InvokeLLM({
      prompt: `You are an AI scheduling assistant for a luxury salon.

Customer Profile:
- Preferred Day: ${preferences.preferred_day || 'Not set'}
- Preferred Time: ${preferences.preferred_time || 'Not set'}
- Preferred Stylist: ${preferences.preferred_stylist || 'Any'}
- Total Past Visits: ${profile.total_visits || 0}
- Last Visit: ${profile.last_visit_date || 'Never'}

Available Slots:
${JSON.stringify(slots, null, 2)}

Task: Analyze these slots and recommend the top 3 best options for this customer.
Consider:
1. Customer's stated preferences
2. Time of day patterns (avoid rush hours if customer values calm experience)
3. Weekend vs weekday based on history
4. Optimal spacing from last visit

Return your analysis.`,
      response_json_schema: {
        type: 'object',
        properties: {
          recommendations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                slot: { type: 'object' },
                score: { type: 'number' },
                reasoning: { type: 'string' }
              }
            }
          },
          overall_insight: { type: 'string' }
        }
      }
    });

    return Response.json({
      suggestions: analysisRes.recommendations,
      insight: analysisRes.overall_insight,
      customer_preferences: preferences
    });

  } catch (error) {
    console.error('AI scheduling suggestions error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});