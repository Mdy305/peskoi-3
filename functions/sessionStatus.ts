import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Check if user is logged in
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ step: "LOGIN" });
    }

    // Get user's business (multi-tenant: user owns one salon)
    const businesses = await base44.entities.Business.filter({
      created_by: user.email
    });

    if (businesses.length === 0) {
      return Response.json({ 
        step: 'CONNECT_SQUARE',
        message: 'No business profile - Square OAuth will create one'
      });
    }

    const business = businesses[0];
    const merchant_id = business.merchant_id;

    // Check if Square is connected for this merchant
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      merchant_id,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({ 
        step: 'CONNECT_SQUARE',
        message: 'Square not connected for this merchant'
      });
    }

    // Square connected - ready
    return Response.json({ 
      step: "READY", 
      user,
      merchant_id,
      connection: {
        merchant_id: connections[0].merchant_id,
        location_name: connections[0].location_name
      }
    });

  } catch (error) {
    console.error("Session status error:", error);
    return Response.json({ step: "LOGIN" }, { status: 500 });
  }
});