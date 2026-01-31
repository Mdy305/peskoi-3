import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

/**
 * Get merchant context for current user
 * Returns { merchant_id, business } or null
 */
export async function getMerchantContext(req) {
  const base44 = createClientFromRequest(req);
  
  // Get current user
  const user = await base44.auth.me();
  if (!user) {
    return null;
  }

  // Find business owned by this user
  const businesses = await base44.entities.Business.filter({
    created_by: user.email
  });

  if (businesses.length === 0) {
    return null;
  }

  // Return first business (user owns one salon)
  const business = businesses[0];
  return {
    merchant_id: business.merchant_id,
    business
  };
}

Deno.serve(async (req) => {
  try {
    const context = await getMerchantContext(req);
    return Response.json({ 
      success: true,
      context 
    });
  } catch (error) {
    return Response.json({ 
      success: false,
      error: error.message 
    }, { status: 500 });
  }
});