import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// PUBLIC ENDPOINT - Square Marketplace OAuth callback
export const config = {
  auth: false
};

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  const appUrl = 'https://peskoi-square.vercel.app';

  if (error) {
    console.error('Square returned error:', error);
    return Response.redirect(`${appUrl}/pages/ConnectSquare?error=${error}`);
  }

  if (!code || !state) {
    console.error('Missing OAuth params');
    return Response.redirect(`${appUrl}/pages/ConnectSquare?error=missing_params`);
  }

  try {
    const base44 = createClientFromRequest(req);

    // Validate state
    const users = await base44.asServiceRole.entities.User.list();
    const install = users.find(u => u.square_oauth_state === state);

    if (!install) {
      console.error('State token invalid');
      return Response.redirect(`${appUrl}/pages/ConnectSquare?error=invalid_state`);
    }

    // Exchange tokens
    const clientId = Deno.env.get('SQUARE_APP_ID');
    const clientSecret = Deno.env.get('SQUARE_CLIENT_SECRET');
    const isSandbox = Deno.env.get('SQUARE_ENV') === 'sandbox';
    const redirectUri = `${Deno.env.get('BASE44_FUNCTION_URL')}/squareOAuthCallback` || `${appUrl}/api/functions/squareOAuthCallback`;

    const baseUrl = isSandbox
      ? 'https://connect.squareupsandbox.com'
      : 'https://connect.squareup.com';

    const tokenResponse = await fetch(`${baseUrl}/oauth2/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri
      })
    });

    if (!tokenResponse.ok) {
      const txt = await tokenResponse.text();
      console.error("Token exchange failed", txt);
      return Response.redirect(`${appUrl}/pages/ConnectSquare?error=exchange_failed`);
    }

    const token = await tokenResponse.json();

    // Fetch locations to verify
    const locationsResponse = await fetch(`${baseUrl}/v2/locations`, {
      headers: {
        'Authorization': `Bearer ${token.access_token}`,
        'Square-Version': '2024-12-18'
      }
    });

    const locationsData = await locationsResponse.json();
    const locations = locationsData.locations || [];
    const location = locations[0] || {}; // Fallback if no location but token flows

    // Token Expiration: Square access tokens expire in 30 days usually, verify `expires_at` in response
    const expiresAt = token.expires_at
      ? new Date(token.expires_at)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // Default +30 days

    // Upsert Connection - Use strict merchant_id isolation
    const existingConnections = await base44.asServiceRole.entities.SquareConnection.filter({
      merchant_id: token.merchant_id
    });

    // Update connection
    if (existingConnections.length > 0) {
      await base44.asServiceRole.entities.SquareConnection.update(existingConnections[0].id, {
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        token_expires_at: expiresAt.toISOString(),
        location_id: location.id,
        status: 'active',
        last_sync: new Date().toISOString()
      });
    } else {
      await base44.asServiceRole.entities.SquareConnection.create({
        merchant_id: token.merchant_id,
        access_token: token.access_token,
        refresh_token: token.refresh_token,
        token_expires_at: expiresAt.toISOString(),
        location_id: location.id,
        is_sandbox: isSandbox,
        status: 'active',
        created_by: install.email
      });
    }

    // Link user to this merchant
    await base44.asServiceRole.entities.User.update(install.id, {
      square_connected: true,
      square_merchant_id: token.merchant_id,
      square_oauth_state: null
    });

    return Response.redirect(`${appUrl}/pages/Dashboard?connected=true`);

  } catch (err) {
    console.error('OAuth System Error:', err);
    return Response.redirect(`${appUrl}/pages/ConnectSquare?error=server_error`);
  }
});