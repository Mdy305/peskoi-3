import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { segment_id } = await req.json();

    // Get segment
    const segment = await base44.entities.ClientSegment.filter({ id: segment_id });
    if (!segment || segment.length === 0) {
      return Response.json({ error: 'Segment not found' }, { status: 404 });
    }

    const criteria = segment[0].criteria;

    // Get all Square customers
    const customersResponse = await base44.functions.invoke('squareGetCustomers', {});
    const customers = customersResponse.data?.customers || [];

    // Get all bookings
    const bookingsResponse = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsResponse.data?.bookings || [];

    // Match clients to segment criteria
    const matches = [];

    for (const customer of customers) {
      const customerBookings = bookings.filter(b => b.customer_id === customer.id);
      
      if (customerBookings.length === 0) continue;

      // Calculate metrics
      const sortedBookings = customerBookings.sort((a, b) => 
        new Date(b.start_at) - new Date(a.start_at)
      );
      const lastVisit = new Date(sortedBookings[0].start_at);
      const daysSinceLastVisit = Math.floor((Date.now() - lastVisit) / (1000 * 60 * 60 * 24));
      const totalVisits = customerBookings.length;

      // Services received
      const servicesReceived = [...new Set(
        customerBookings
          .filter(b => b.appointment_segments)
          .flatMap(b => b.appointment_segments.map(s => s.service_variation_id))
      )];

      // Apply filters
      let matches_criteria = true;

      if (criteria.days_since_last_visit_min && daysSinceLastVisit < criteria.days_since_last_visit_min) {
        matches_criteria = false;
      }
      if (criteria.days_since_last_visit_max && daysSinceLastVisit > criteria.days_since_last_visit_max) {
        matches_criteria = false;
      }
      if (criteria.total_visits_min && totalVisits < criteria.total_visits_min) {
        matches_criteria = false;
      }

      // Loyalty tier logic
      let tier = 'standard';
      if (totalVisits >= 20) tier = 'vip';
      else if (totalVisits >= 10) tier = 'high';
      else if (totalVisits >= 5) tier = 'medium';

      if (criteria.loyalty_tier && tier !== criteria.loyalty_tier) {
        matches_criteria = false;
      }

      if (matches_criteria) {
        matches.push({
          customer_id: customer.id,
          name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim(),
          email: customer.email_address,
          phone: customer.phone_number,
          total_visits: totalVisits,
          days_since_last_visit: daysSinceLastVisit,
          loyalty_tier: tier
        });
      }
    }

    // Update segment size
    await base44.asServiceRole.entities.ClientSegment.update(segment_id, {
      estimated_size: matches.length
    });

    return Response.json({
      success: true,
      segment_size: matches.length,
      clients: matches
    });

  } catch (error) {
    console.error('Analyze segment error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});