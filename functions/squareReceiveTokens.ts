import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Receives Square tokens forwarded from external OAuth handler (Vercel/Cloudflare)
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { access_token, refresh_token, merchant_id, expires_at, location_id, location_name } = body;

    // Validate required fields
    if (!access_token || !refresh_token || !merchant_id || !expires_at) {
      return Response.json({ 
        error: 'Missing required token data',
        required: ['access_token', 'refresh_token', 'merchant_id', 'expires_at']
      }, { status: 400 });
    }

    // Check if connection exists
    const existing = await base44.asServiceRole.entities.SquareConnection.filter({
      merchant_id
    });

    const connectionData = {
      access_token,
      refresh_token,
      merchant_id,
      token_expires_at: expires_at,
      location_id: location_id || null,
      location_name: location_name || null,
      status: 'active',
      last_sync: new Date().toISOString(),
      is_sandbox: Deno.env.get('SQUARE_ENV') === 'sandbox'
    };

    if (existing.length > 0) {
      await base44.asServiceRole.entities.SquareConnection.update(
        existing[0].id,
        connectionData
      );
    } else {
      await base44.asServiceRole.entities.SquareConnection.create({
        ...connectionData,
        created_by: user.email
      });
    }

    // Create business profile if not exists
    const existingBusiness = await base44.asServiceRole.entities.Business.filter({
      merchant_id
    });

    if (existingBusiness.length === 0) {
      await base44.asServiceRole.entities.Business.create({
        merchant_id,
        business_name: location_name || 'My Business',
        business_type: 'salon',
        created_by: user.email
      });
    }

    // Set global Square connection flag on user
    await base44.auth.updateMe({
      square_connected: true,
      square_merchant_id: merchant_id
    });

    return Response.json({ 
      success: true,
      merchant_id,
      message: 'Square connection stored successfully'
    });

  } catch (error) {
    console.error('Token storage error:', error);
    return Response.json({ 
      error: 'Failed to store tokens',
      details: error.message 
    }, { status: 500 });
  }
});