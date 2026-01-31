import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const clientId = Deno.env.get('Production_Application_ID');
    const isSandbox = Deno.env.get('SQUARE_ENV') === 'sandbox';
    const appUrl = 'https://peskoi-square.vercel.app';
    const redirectUri = `${appUrl}/api/functions/squareOAuthCallback`;

    return Response.json({
      client_id: clientId || 'NOT CONFIGURED',
      redirect_uri: redirectUri,
      environment: isSandbox ? 'sandbox' : 'production',
      app_url: appUrl
    });

  } catch (error) {
    console.error('Config fetch error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});