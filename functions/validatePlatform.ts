import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { validatePlatformConnection } from './adapters/adapterFactory.js';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { platform, config } = await req.json();

    const isValid = await validatePlatformConnection(platform, config);

    return Response.json({
      valid: isValid,
      platform
    });

  } catch (error) {
    console.error('Validation error:', error);
    return Response.json({
      valid: false,
      error: error.message
    }, { status: 500 });
  }
});