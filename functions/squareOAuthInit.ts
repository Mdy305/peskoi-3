import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Square OAuth credentials (set via Base44 secrets)
    const clientId = Deno.env.get('SQUARE_APP_ID');
    const isSandbox = Deno.env.get('SQUARE_ENV') === 'sandbox';

    if (!clientId) {
      return Response.json({
        error: 'SQUARE_APP_ID not configured',
        message: 'Set SQUARE_APP_ID in secrets'
      }, { status: 500 });
    }

    // Generate state token for CSRF protection
    const state = crypto.randomUUID();
    
    // Store state in session (we'll validate it on callback)
    await base44.auth.updateMe({
      square_oauth_state: state
    });

    // Required scopes for PESKOI™
    const scopes = [
      'APPOINTMENTS_READ',
      'APPOINTMENTS_WRITE',
      'CUSTOMERS_READ',
      'CUSTOMERS_WRITE',
      'MERCHANT_PROFILE_READ',
      'ITEMS_READ'
    ];

    // Build OAuth authorization URL
    const baseUrl = isSandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';
    
    // Build redirect URI - use actual app URL from Base44
    const appUrl = Deno.env.get('Production_URL') || 'https://peskoi.com';
    const redirectUri = `${appUrl}/api/functions/squareOAuthCallback`;
    
    const authUrl = new URL(`${baseUrl}/oauth2/authorize`);
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('scope', scopes.join(' '));
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('session', 'false');

    return Response.json({
      authorization_url: authUrl.toString(),
      state: state
    });

  } catch (error) {
    console.error('OAuth init error:', error);
    return Response.json({
      error: error.message || 'Unknown error',
      details: error.toString(),
      stack: error.stack
    }, { status: 500 });
  }
});