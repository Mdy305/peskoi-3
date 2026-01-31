import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get services from Square
    const servicesRes = await base44.functions.invoke('squareGetServices', {});
    const services = servicesRes.data?.services || [];

    const serviceMenu = services.map(s => ({
      id: s.id,
      name: s.name,
      price: s.variations?.[0]?.price_money?.amount 
        ? `$${(s.variations[0].price_money.amount / 100).toFixed(0)}`
        : 'Price varies',
      duration: s.variations?.[0]?.service_duration || 'Duration varies',
      description: s.description || ''
    }));

    return Response.json({
      services: serviceMenu
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});