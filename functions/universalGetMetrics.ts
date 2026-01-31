import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { getAdapter } from './adapters/adapterFactory.js';

/**
 * Universal Platform Metrics
 * Works with any connected booking platform
 */

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get business
    const businesses = await base44.asServiceRole.entities.Business.list();
    if (businesses.length === 0) {
      return Response.json({ error: 'No business configured' }, { status: 400 });
    }

    const business = businesses[0];
    const adapter = getAdapter(business.booking_platform || 'square', business);

    // Fetch real metrics from platform
    const bookings = await adapter.getBookings();
    const customers = await adapter.getCustomers();

    const today = new Date().toISOString().split('T')[0];
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

    // Calculate metrics
    const todayBookings = bookings.filter(b => {
      const bookingDate = (b.start_at || b.appointment_date || '').split('T')[0];
      return bookingDate === today && !(b.status || '').toLowerCase().includes('cancel');
    }).length;

    const upcomingBookings = bookings.filter(b => {
      const bookingDate = (b.start_at || b.appointment_date || '').split('T')[0];
      return bookingDate > today && !(b.status || '').toLowerCase().includes('cancel');
    }).length;

    const newCustomers = customers.filter(c => {
      const created = (c.created_at || c.created_date || '').split('T')[0];
      return created >= thirtyDaysAgo;
    }).length;

    // Calculate projected revenue from upcoming bookings
    const totalRevenue = bookings
      .filter(b => {
        const bookingDate = (b.start_at || b.appointment_date || '').split('T')[0];
        return bookingDate >= today && !(b.status || '').toLowerCase().includes('cancel');
      })
      .reduce((sum, b) => {
        const amount = b.total_money?.amount || b.price_estimate || 0;
        return sum + (amount / 100); // Convert cents to dollars
      }, 0);

    return Response.json({
      todayBookings,
      upcomingBookings,
      newCustomers,
      totalRevenue: Math.round(totalRevenue)
    });

  } catch (error) {
    console.error('Universal metrics error:', error);
    return Response.json({ 
      error: 'Failed to fetch metrics',
      todayBookings: 0,
      upcomingBookings: 0,
      newCustomers: 0,
      totalRevenue: 0
    }, { status: 500 });
  }
});