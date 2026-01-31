import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state'); // This is the client_id

    if (!code || !state) {
      return Response.json({ error: 'Missing code or state' }, { status: 400 });
    }

    const base44 = createClientFromRequest(req);

    // Exchange code for tokens
    const SQUARE_APP_ID = Deno.env.get('SQUARE_APPLICATION_ID');
    const SQUARE_APP_SECRET = Deno.env.get('SQUARE_APPLICATION_SECRET');
    const REDIRECT_URI = Deno.env.get('SQUARE_REDIRECT_URI');

    const tokenResponse = await fetch('https://connect.squareup.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: SQUARE_APP_ID,
        client_secret: SQUARE_APP_SECRET,
        code,
        redirect_uri: REDIRECT_URI,
        grant_type: 'authorization_code'
      })
    });

    const tokenData = await tokenResponse.json();

    if (!tokenData.access_token) {
      throw new Error('Failed to obtain Square access token');
    }

    // Get merchant info
    const merchantResponse = await fetch('https://connect.squareup.com/v2/merchants', {
      headers: { 
        'Authorization': `Bearer ${tokenData.access_token}`,
        'Square-Version': '2024-10-17'
      }
    });

    const merchantData = await merchantResponse.json();
    const merchant = merchantData.merchant?.[0];

    if (!merchant) {
      throw new Error('Failed to retrieve merchant data');
    }

    // Update SaaS client with Square credentials
    await base44.asServiceRole.entities.SaasClient.update(state, {
      square_merchant_id: merchant.id,
      square_access_token: tokenData.access_token,
      square_refresh_token: tokenData.refresh_token,
      square_location_id: merchant.main_location_id,
      onboarding_completed: true
    });

    // Redirect to success page
    return Response.redirect(`${Deno.env.get('BASE44_APP_URL')}/SaasOnboardingSuccess?client_id=${state}`, 302);

  } catch (error) {
    console.error('Square callback error:', error);
    return Response.json(
      { error: error.message || 'OAuth callback failed' },
      { status: 500 }
    );
  }
});