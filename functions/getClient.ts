import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { phone_number } = await req.json();

    if (!phone_number) {
      return Response.json({ error: 'phone_number required' }, { status: 400 });
    }

    // Get Square customer by phone
    const customersRes = await base44.functions.invoke('squareGetCustomers', {});
    const customers = customersRes.data?.customers || [];
    
    const customer = customers.find(c => c.phone_number === phone_number);

    if (!customer) {
      return Response.json({ found: false });
    }

    // Get their booking history
    const bookingsRes = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsRes.data?.bookings || [];
    
    const clientBookings = bookings.filter(b => b.customer_id === customer.id);

    return Response.json({
      found: true,
      client: {
        id: customer.id,
        name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim(),
        phone: customer.phone_number,
        email: customer.email_address,
        total_visits: clientBookings.length,
        last_visit: clientBookings.length > 0 
          ? new Date(clientBookings[0].start_at).toISOString().split('T')[0]
          : null
      }
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});