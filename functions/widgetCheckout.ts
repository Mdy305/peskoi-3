import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const { widget_client_id, service_id, customer_info, appointment_time, session_id } = await req.json();

    if (!widget_client_id) {
      return Response.json({ error: 'Missing widget_client_id' }, { status: 400 });
    }

    const base44 = createClientFromRequest(req);

    // Get SaaS client
    const clients = await base44.asServiceRole.entities.SaasClient.filter({ widget_client_id });
    if (!clients || clients.length === 0) {
      return Response.json({ error: 'Invalid client ID' }, { status: 404 });
    }

    const saasClient = clients[0];

    if (!saasClient.square_access_token) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    // Get service details from Square
    const catalogRes = await fetch(`https://connect.squareup.com/v2/catalog/object/${service_id}`, {
      headers: {
        'Authorization': `Bearer ${saasClient.square_access_token}`,
        'Square-Version': '2024-10-17'
      }
    });

    const catalogData = await catalogRes.json();
    if (!catalogData.object) {
      return Response.json({ error: 'Service not found' }, { status: 404 });
    }

    const service = catalogData.object;
    const variation = service.item_data?.variations?.[0];
    const priceAmount = variation?.item_variation_data?.price_money?.amount || 0;

    // CRITICAL: Verify LIVE availability before payment
    if (appointment_time) {
      const availCheck = await fetch('https://connect.squareup.com/v2/bookings/availability/search', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${saasClient.square_access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-10-17'
        },
        body: JSON.stringify({
          query: {
            filter: {
              location_id: saasClient.square_location_id,
              segment_filters: [{
                service_variation_id: variation.id
              }],
              start_at_range: {
                start_at: new Date(new Date(appointment_time).getTime() - 3600000).toISOString(),
                end_at: new Date(new Date(appointment_time).getTime() + 3600000).toISOString()
              }
            }
          }
        })
      });

      if (!availCheck.ok) {
        return Response.json({ error: 'Cannot verify availability' }, { status: 503 });
      }

      const availData = await availCheck.json();
      const isAvailable = availData.availabilities?.some(slot => 
        new Date(slot.start_at).getTime() === new Date(appointment_time).getTime()
      );

      if (!isAvailable) {
        return Response.json({ 
          error: 'BOOKING BLOCKED — Time slot no longer available' 
        }, { status: 409 });
      }
    }

    // Calculate 1% Peskoi commission
    const peskoiCommission = Math.round(priceAmount * 0.01);
    const clientRevenue = priceAmount - peskoiCommission;

    // Create Square order ONLY after availability confirmed
    const orderPayload = {
      order: {
        location_id: saasClient.square_location_id,
        line_items: [{
          name: service.item_data.name,
          quantity: '1',
          base_price_money: {
            amount: priceAmount,
            currency: 'USD'
          }
        }]
      },
      idempotency_key: `${widget_client_id}_${Date.now()}`
    };

    const orderRes = await fetch('https://connect.squareup.com/v2/orders', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${saasClient.square_access_token}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-10-17'
      },
      body: JSON.stringify(orderPayload)
    });

    const orderData = await orderRes.json();
    if (!orderData.order) {
      throw new Error('Failed to create Square order');
    }

    // Create checkout link
    const checkoutPayload = {
      idempotency_key: `checkout_${widget_client_id}_${Date.now()}`,
      order: {
        order_id: orderData.order.id,
        location_id: saasClient.square_location_id
      },
      redirect_url: `${Deno.env.get('BASE44_APP_URL')}/widget-payment-success?session=${session_id}`,
      merchant_support_email: saasClient.owner_email
    };

    const checkoutRes = await fetch('https://connect.squareup.com/v2/online-checkout/payment-links', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${saasClient.square_access_token}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-10-17'
      },
      body: JSON.stringify(checkoutPayload)
    });

    const checkoutData = await checkoutRes.json();
    if (!checkoutData.payment_link) {
      throw new Error('Failed to create checkout link');
    }

    // Log pending transaction
    const transaction = await base44.asServiceRole.entities.WidgetTransaction.create({
      saas_client_id: saasClient.id,
      widget_client_id,
      square_order_id: orderData.order.id,
      amount_total: priceAmount,
      peskoi_commission: peskoiCommission,
      client_revenue: clientRevenue,
      customer_name: customer_info?.name,
      customer_email: customer_info?.email,
      customer_phone: customer_info?.phone,
      service_booked: service.item_data.name,
      appointment_time: appointment_time,
      conversation_id: session_id,
      status: 'pending'
    });

    return Response.json({
      success: true,
      checkout_url: checkoutData.payment_link.url,
      order_id: orderData.order.id,
      transaction_id: transaction.id
    });

  } catch (error) {
    console.error('Widget checkout error:', error);
    return Response.json(
      { error: error.message || 'Failed to create checkout' },
      { status: 500 }
    );
  }
});