import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { saas_client_id } = await req.json();

    if (!saas_client_id) {
      return Response.json({ error: 'saas_client_id required' }, { status: 400 });
    }

    const clients = await base44.asServiceRole.entities.SaasClient.filter({ id: saas_client_id });
    if (!clients || clients.length === 0) {
      return Response.json({ error: 'Client not found' }, { status: 404 });
    }

    const client = clients[0];

    if (!client.square_refresh_token) {
      return Response.json({ error: 'No refresh token available' }, { status: 400 });
    }

    const SQUARE_APP_ID = Deno.env.get('SQUARE_APPLICATION_ID');
    const SQUARE_APP_SECRET = Deno.env.get('SQUARE_APPLICATION_SECRET');

    const response = await fetch('https://connect.squareup.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: SQUARE_APP_ID,
        client_secret: SQUARE_APP_SECRET,
        refresh_token: client.square_refresh_token,
        grant_type: 'refresh_token'
      })
    });

    if (!response.ok) {
      const error = await response.json();
      console.error('Token refresh failed:', error);
      
      // Mark connection as expired
      await base44.asServiceRole.entities.SaasClient.update(client.id, {
        subscription_status: 'paused'
      });

      return Response.json({ 
        error: 'Token refresh failed. Client needs to reconnect Square.' 
      }, { status: 401 });
    }

    const tokenData = await response.json();

    // Update tokens
    await base44.asServiceRole.entities.SaasClient.update(client.id, {
      square_access_token: tokenData.access_token,
      square_refresh_token: tokenData.refresh_token
    });

    return Response.json({
      success: true,
      access_token: tokenData.access_token
    });

  } catch (error) {
    console.error('Refresh token error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});