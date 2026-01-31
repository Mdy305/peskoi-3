import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { client_id } = await req.json();

    // Get SaaS client
    const saasClient = await base44.asServiceRole.entities.SaasClient.filter({ id: client_id });
    if (!saasClient || saasClient.length === 0) {
      return Response.json({ error: 'Client not found' }, { status: 404 });
    }

    const SQUARE_APP_ID = Deno.env.get('SQUARE_APPLICATION_ID');
    const REDIRECT_URI = Deno.env.get('SQUARE_REDIRECT_URI');

    // Generate Square OAuth URL with client_id as state
    const authUrl = `https://connect.squareup.com/oauth2/authorize?client_id=${SQUARE_APP_ID}&scope=MERCHANT_PROFILE_READ+PAYMENTS_READ+PAYMENTS_WRITE+ORDERS_READ+ORDERS_WRITE+APPOINTMENTS_READ+APPOINTMENTS_WRITE+CUSTOMERS_READ+CUSTOMERS_WRITE&session=false&state=${client_id}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`;

    return Response.json({
      success: true,
      auth_url: authUrl
    });

  } catch (error) {
    console.error('Square connect error:', error);
    return Response.json(
      { error: error.message || 'Failed to generate Square auth URL' },
      { status: 500 }
    );
  }
});