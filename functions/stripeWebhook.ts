import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';
import Stripe from 'npm:stripe@17.5.0';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY'));

Deno.serve(async (req) => {
  try {
    const body = await req.text();
    const signature = req.headers.get('stripe-signature');
    const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');

    if (!signature || !webhookSecret) {
      return Response.json({ error: 'Missing signature or secret' }, { status: 400 });
    }

    // Verify webhook signature
    let event;
    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
    } catch (err) {
      console.error('Webhook signature verification failed:', err.message);
      return Response.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const base44 = createClientFromRequest(req);

    // Handle events
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const clientId = session.metadata.saas_client_id;
        const tier = session.metadata.tier;

        if (clientId && session.subscription) {
          const subscription = await stripe.subscriptions.retrieve(session.subscription);
          
          await base44.asServiceRole.entities.SaasClient.update(clientId, {
            stripe_subscription_id: subscription.id,
            subscription_tier: tier,
            subscription_status: subscription.status,
            subscription_current_period_end: new Date(subscription.current_period_end * 1000).toISOString(),
            monthly_fee: tier === 'starter' ? 99 : tier === 'professional' ? 199 : 499
          });
        }
        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object;
        const customerId = subscription.customer;

        const clients = await base44.asServiceRole.entities.SaasClient.filter({
          stripe_customer_id: customerId
        });

        if (clients && clients.length > 0) {
          await base44.asServiceRole.entities.SaasClient.update(clients[0].id, {
            subscription_status: subscription.status,
            subscription_current_period_end: new Date(subscription.current_period_end * 1000).toISOString()
          });
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        const customerId = subscription.customer;

        const clients = await base44.asServiceRole.entities.SaasClient.filter({
          stripe_customer_id: customerId
        });

        if (clients && clients.length > 0) {
          await base44.asServiceRole.entities.SaasClient.update(clients[0].id, {
            subscription_status: 'canceled',
            stripe_subscription_id: null
          });
        }
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object;
        const customerId = invoice.customer;

        const clients = await base44.asServiceRole.entities.SaasClient.filter({
          stripe_customer_id: customerId
        });

        if (clients && clients.length > 0) {
          await base44.asServiceRole.entities.SaasClient.update(clients[0].id, {
            subscription_status: 'past_due'
          });
        }
        break;
      }
    }

    return Response.json({ received: true });

  } catch (error) {
    console.error('Stripe webhook error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});