import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get OAuth token
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        error: 'SYSTEM BLOCKED — Square OAuth not connected'
      }, { status: 403 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    // List catalog items of type SERVICE
    let accessToken = connection.access_token;
    let response = await fetch(`${baseUrl}/v2/catalog/list?types=ITEM`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      }
    });

    // Auto-refresh token if expired
    if (response.status === 401) {
      await base44.asServiceRole.entities.SquareConnection.update(connection.id, {
        status: 'expired'
      });

      const refreshRes = await fetch('https://connect.squareup.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: Deno.env.get('SQUARE_APPLICATION_ID'),
          client_secret: Deno.env.get('SQUARE_APPLICATION_SECRET'),
          refresh_token: connection.refresh_token,
          grant_type: 'refresh_token'
        })
      });

      if (refreshRes.ok) {
        const tokenData = await refreshRes.json();
        await base44.asServiceRole.entities.SquareConnection.update(connection.id, {
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          status: 'active'
        });
        accessToken = tokenData.access_token;

        response = await fetch(`${baseUrl}/v2/catalog/list?types=ITEM`, {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Square-Version': '2024-12-18'
          }
        });
      }
    }

    if (!response.ok) {
      const error = await response.json();
      console.error('Square catalog error:', error);
      return Response.json({
        error: 'Failed to fetch services from Square',
        details: error
      }, { status: response.status });
    }

    const data = await response.json();
    
    // Filter for service items only
    const services = (data.objects || [])
      .filter(obj => obj.type === 'ITEM')
      .map(item => ({
        id: item.id,
        name: item.item_data.name,
        description: item.item_data.description,
        variations: (item.item_data.variations || []).map(v => ({
          id: v.id,
          name: v.item_variation_data.name,
          price: v.item_variation_data.price_money?.amount 
            ? v.item_variation_data.price_money.amount / 100 
            : 0,
          duration_minutes: v.item_variation_data.service_duration || 60
        }))
      }));

    return Response.json({
      services,
      source: 'square'
    });

  } catch (error) {
    console.error('Square services error:', error);
    return Response.json({
      error: error.message || 'Failed to get services'
    }, { status: 500 });
  }
});