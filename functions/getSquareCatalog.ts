import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { saas_client_id } = await req.json();

    if (!saas_client_id) {
      return Response.json({ error: 'saas_client_id required' }, { status: 400 });
    }

    const clients = await base44.asServiceRole.entities.SaasClient.filter({
      id: saas_client_id
    });

    if (!clients || clients.length === 0) {
      return Response.json({ error: 'Client not found' }, { status: 404 });
    }

    const client = clients[0];

    if (!client.square_access_token) {
      return Response.json({ 
        success: false, 
        items: [],
        categories: []
      });
    }

    let accessToken = client.square_access_token;
    let response = await fetch('https://connect.squareup.com/v2/catalog/list?types=ITEM,CATEGORY', {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Square-Version': '2024-10-17'
      }
    });

    // Auto-refresh token if expired
    if (response.status === 401) {
      const refreshRes = await base44.asServiceRole.functions.invoke('squareRefreshToken', {
        saas_client_id: saas_client_id
      });
      
      if (refreshRes.data?.success) {
        accessToken = refreshRes.data.access_token;
        response = await fetch('https://connect.squareup.com/v2/catalog/list?types=ITEM,CATEGORY', {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Square-Version': '2024-10-17'
          }
        });
      }
    }

    const data = await response.json();

    if (!data.objects) {
      return Response.json({ 
        success: true, 
        items: [],
        categories: []
      });
    }

    const categories = data.objects
      .filter(obj => obj.type === 'CATEGORY')
      .map(cat => ({
        id: cat.id,
        name: cat.category_data?.name || 'Uncategorized'
      }));

    const items = data.objects
      .filter(obj => obj.type === 'ITEM')
      .map(obj => ({
        id: obj.id,
        name: obj.item_data?.name,
        price: (obj.item_data?.variations?.[0]?.item_variation_data?.price_money?.amount || 0) / 100,
        category_id: obj.item_data?.category_id || null,
        category_name: categories.find(c => c.id === obj.item_data?.category_id)?.name || 'Uncategorized'
      }));

    return Response.json({
      success: true,
      items,
      categories
    });

  } catch (error) {
    console.error('Get catalog error:', error);
    return Response.json(
      { error: error.message },
      { status: 500 }
    );
  }
});