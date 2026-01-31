import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import Stripe from 'npm:stripe@17.5.0';

Deno.serve(async (req) => {
  try {
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
    
    if (!stripeKey || !webhookSecret) {
      return Response.json({ error: 'Stripe not configured' }, { status: 500 });
    }

    const stripe = new Stripe(stripeKey);
    const base44 = createClientFromRequest(req);
    
    const body = await req.text();
    const signature = req.headers.get('stripe-signature');

    if (!signature) {
      return Response.json({ error: 'No signature' }, { status: 400 });
    }

    // Verify webhook signature
    let event;
    try {
      event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
    } catch (err) {
      console.error('Webhook signature verification failed:', err.message);
      return Response.json({ error: 'Invalid signature' }, { status: 401 });
    }

    // Handle events
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const orderId = session.metadata.order_id;
        const merchantId = session.metadata.merchant_id;

        if (orderId) {
          // Update order status
          await base44.asServiceRole.entities.ProductOrder.update(orderId, {
            status: 'paid',
            stripe_payment_intent_id: session.payment_intent,
            shipping_address: session.shipping_details?.address || undefined
          });

          // Update product stock
          const orders = await base44.asServiceRole.entities.ProductOrder.filter({ id: orderId });
          if (orders && orders.length > 0) {
            const order = orders[0];
            for (const item of order.items) {
              const products = await base44.asServiceRole.entities.Product.filter({
                id: item.product_id,
                merchant_id: merchantId
              });
              
              if (products && products.length > 0) {
                const product = products[0];
                const newStock = Math.max(0, (product.stock_quantity || 0) - item.quantity);
                await base44.asServiceRole.entities.Product.update(product.id, {
                  stock_quantity: newStock
                });
              }
            }
          }
        }
        break;
      }

      case 'checkout.session.expired':
      case 'payment_intent.payment_failed': {
        const session = event.data.object;
        const orderId = session.metadata?.order_id;

        if (orderId) {
          await base44.asServiceRole.entities.ProductOrder.update(orderId, {
            status: 'failed'
          });
        }
        break;
      }

      case 'charge.refunded': {
        const charge = event.data.object;
        const paymentIntentId = charge.payment_intent;

        // Find order by payment intent
        const orders = await base44.asServiceRole.entities.ProductOrder.filter({
          stripe_payment_intent_id: paymentIntentId
        });

        if (orders && orders.length > 0) {
          await base44.asServiceRole.entities.ProductOrder.update(orders[0].id, {
            status: 'refunded'
          });
        }
        break;
      }
    }

    return Response.json({ received: true });

  } catch (error) {
    console.error('Webhook error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});