import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';
import Stripe from 'npm:stripe@17.5.0';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY'));

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { client_id, tier } = await req.json();

    if (!client_id || !tier) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Get client
    const clients = await base44.asServiceRole.entities.SaasClient.filter({ id: client_id });
    if (!clients || clients.length === 0) {
      return Response.json({ error: 'Client not found' }, { status: 404 });
    }

    const client = clients[0];

    // Define pricing
    const priceIds = {
      starter: Deno.env.get('STRIPE_PRICE_STARTER'),
      professional: Deno.env.get('STRIPE_PRICE_PROFESSIONAL'),
      enterprise: Deno.env.get('STRIPE_PRICE_ENTERPRISE')
    };

    const priceId = priceIds[tier];
    if (!priceId) {
      return Response.json({ error: 'Invalid tier or price not configured' }, { status: 400 });
    }

    // Create or get Stripe customer
    let customerId = client.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: client.owner_email,
        name: client.business_name,
        metadata: {
          saas_client_id: client.id,
          business_name: client.business_name
        }
      });
      customerId = customer.id;

      await base44.asServiceRole.entities.SaasClient.update(client.id, {
        stripe_customer_id: customerId
      });
    }

    // Create checkout session
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{
        price: priceId,
        quantity: 1
      }],
      success_url: `${Deno.env.get('BASE44_APP_URL')}/subscription-success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${Deno.env.get('BASE44_APP_URL')}/subscription-management`,
      metadata: {
        saas_client_id: client.id,
        tier
      }
    });

    return Response.json({
      success: true,
      checkout_url: session.url,
      session_id: session.id
    });

  } catch (error) {
    console.error('Stripe checkout error:', error);
    return Response.json(
      { error: error.message || 'Failed to create checkout' },
      { status: 500 }
    );
  }
});