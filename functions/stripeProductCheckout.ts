import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import Stripe from 'npm:stripe@17.5.0';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (!stripeKey) {
      return Response.json({ 
        error: 'Stripe not configured',
        message: 'Please set STRIPE_SECRET_KEY in environment variables'
      }, { status: 500 });
    }

    const stripe = new Stripe(stripeKey);
    
    const { items, customer_email, customer_name, customer_phone, merchant_id } = await req.json();

    if (!items || items.length === 0) {
      return Response.json({ error: 'No items provided' }, { status: 400 });
    }

    if (!customer_email || !merchant_id) {
      return Response.json({ error: 'Missing customer_email or merchant_id' }, { status: 400 });
    }

    // Fetch products to validate and get current prices
    const productIds = items.map(item => item.product_id);
    const products = await base44.asServiceRole.entities.Product.filter({
      id: { $in: productIds },
      merchant_id: merchant_id,
      is_active: true
    });

    if (products.length !== items.length) {
      return Response.json({ error: 'Some products not found or inactive' }, { status: 400 });
    }

    // Build line items with current prices
    const lineItems = items.map(item => {
      const product = products.find(p => p.id === item.product_id);
      return {
        price_data: {
          currency: 'usd',
          product_data: {
            name: product.name,
            description: product.description || undefined,
            images: product.image_url ? [product.image_url] : undefined
          },
          unit_amount: Math.round(product.price * 100) // Convert to cents
        },
        quantity: item.quantity
      };
    });

    const totalAmount = items.reduce((sum, item) => {
      const product = products.find(p => p.id === item.product_id);
      return sum + (product.price * item.quantity);
    }, 0);

    // Create pending order
    const order = await base44.asServiceRole.entities.ProductOrder.create({
      merchant_id,
      customer_email,
      customer_name: customer_name || undefined,
      customer_phone: customer_phone || undefined,
      items: items.map(item => {
        const product = products.find(p => p.id === item.product_id);
        return {
          product_id: item.product_id,
          product_name: product.name,
          quantity: item.quantity,
          price: product.price
        };
      }),
      total_amount: totalAmount,
      status: 'pending'
    });

    // Create Stripe checkout session
    const appUrl = Deno.env.get('Production_URL') || 'https://peskoi-square.vercel.app';
    
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: lineItems,
      customer_email,
      success_url: `${appUrl}/pages/Products?order_success=true&order_id=${order.id}`,
      cancel_url: `${appUrl}/pages/Products?order_cancelled=true`,
      metadata: {
        order_id: order.id,
        merchant_id
      },
      shipping_address_collection: {
        allowed_countries: ['US', 'CA']
      }
    });

    // Update order with session ID
    await base44.asServiceRole.entities.ProductOrder.update(order.id, {
      stripe_session_id: session.id
    });

    return Response.json({
      success: true,
      checkout_url: session.url,
      session_id: session.id,
      order_id: order.id
    });

  } catch (error) {
    console.error('Product checkout error:', error);
    return Response.json({
      error: error.message || 'Failed to create checkout'
    }, { status: 500 });
  }
});