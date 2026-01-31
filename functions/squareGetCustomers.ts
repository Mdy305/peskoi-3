import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get active Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox
      ? 'https://connect.squareupsandbox.com'
      : 'https://connect.squareup.com';

    // Fetch customers from Square
    let accessToken = connection.access_token;
    let customersResponse = await fetch(
      `${baseUrl}/v2/customers?limit=100&sort_field=CREATED_AT&sort_order=DESC`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Square-Version': '2024-12-18'
        }
      }
    );

    // Auto-refresh token if expired
    if (customersResponse.status === 401) {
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

        customersResponse = await fetch(
          `${baseUrl}/v2/customers?limit=100&sort_field=CREATED_AT&sort_order=DESC`,
          {
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Square-Version': '2024-12-18'
            }
          }
        );
      }
    }

    if (!customersResponse.ok) {
      const error = await customersResponse.text();
      return Response.json({ error: 'Failed to fetch customers', details: error }, { status: 500 });
    }

    const customersData = await customersResponse.json();
    return Response.json({ customers: customersData.customers || [] });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});