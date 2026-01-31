import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { agency_id, event_type, revenue_amount, client_id } = await req.json();

    if (!agency_id) {
      return Response.json({ error: 'Missing agency_id' }, { status: 400 });
    }

    // Get agency
    const agencies = await base44.asServiceRole.entities.Agency.filter({ id: agency_id });
    if (!agencies || agencies.length === 0) {
      return Response.json({ error: 'Agency not found' }, { status: 404 });
    }

    const agency = agencies[0];

    // Update agency analytics based on event type
    const updates = {};

    if (event_type === 'booking_completed' && revenue_amount) {
      const agencyCommission = Math.round(revenue_amount * agency.commission_rate);
      updates.total_revenue = (agency.total_revenue || 0) + revenue_amount;
      updates.agency_commission_earned = (agency.agency_commission_earned || 0) + agencyCommission;
    }

    if (event_type === 'client_added') {
      updates.total_clients = (agency.total_clients || 0) + 1;
    }

    if (Object.keys(updates).length > 0) {
      await base44.asServiceRole.entities.Agency.update(agency_id, updates);
    }

    return Response.json({
      success: true,
      agency_id,
      event_type,
      updates
    });

  } catch (error) {
    console.error('Agency analytics error:', error);
    return Response.json(
      { error: error.message || 'Failed to track analytics' },
      { status: 500 }
    );
  }
});