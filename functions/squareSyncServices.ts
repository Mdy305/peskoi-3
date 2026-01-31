import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get Square connection
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({ error: 'No active Square connection' }, { status: 400 });
    }

    const connection = connections[0];
    const isSandbox = connection.is_sandbox || false;
    const baseUrl = isSandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    // Fetch catalog items (services)
    const catalogResponse = await fetch(`${baseUrl}/v2/catalog/list?types=ITEM`, {
      headers: {
        'Authorization': `Bearer ${connection.access_token}`,
        'Square-Version': '2024-12-18'
      }
    });

    if (!catalogResponse.ok) {
      const error = await catalogResponse.text();
      console.error('Square catalog fetch failed:', error);
      return Response.json({ error: 'Failed to fetch Square catalog' }, { status: 500 });
    }

    const catalogData = await catalogResponse.json();
    const items = catalogData.objects || [];

    // Transform Square items to service format
    const services = items
      .filter(item => item.type === 'ITEM' && item.item_data)
      .map(item => {
        const itemData = item.item_data;
        const variation = itemData.variations?.[0];
        const price = variation?.item_variation_data?.price_money?.amount 
          ? variation.item_variation_data.price_money.amount / 100 
          : 0;

        return {
          square_id: item.id,
          name: itemData.name,
          duration: 60, // Default, Square doesn't always provide duration
          price: price
        };
      });

    // Update Business entity with synced services
    const businesses = await base44.entities.Business.filter({
      merchant_id: connection.merchant_id
    });

    if (businesses.length === 0) {
      return Response.json({ error: 'Business not found' }, { status: 404 });
    }

    const business = businesses[0];
    await base44.entities.Business.update(business.id, {
      services: services.map(s => ({
        name: s.name,
        duration: s.duration,
        price: s.price
      }))
    });

    // Update ServicePreference records
    for (const service of services) {
      const existing = await base44.entities.ServicePreference.filter({
        square_service_id: service.square_id
      });

      if (existing.length === 0) {
        await base44.entities.ServicePreference.create({
          square_service_id: service.square_id,
          service_name: service.name,
          is_visible: true,
          is_bookable: true,
          last_synced: new Date().toISOString()
        });
      } else {
        await base44.entities.ServicePreference.update(existing[0].id, {
          service_name: service.name,
          last_synced: new Date().toISOString()
        });
      }
    }

    // Update connection last sync
    await base44.entities.SquareConnection.update(connection.id, {
      last_sync: new Date().toISOString()
    });

    return Response.json({
      success: true,
      services_synced: services.length,
      services: services
    });

  } catch (error) {
    console.error('Service sync error:', error);
    return Response.json({
      error: error.message,
      stack: error.stack
    }, { status: 500 });
  }
});