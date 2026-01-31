import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { service_id, is_visible, is_bookable } = await req.json();

    if (!service_id) {
      return Response.json({ error: 'service_id required' }, { status: 400 });
    }

    // Find existing preference
    const existing = await base44.asServiceRole.entities.ServicePreference.filter({
      square_service_id: service_id,
      created_by: user.email
    });

    if (existing.length === 0) {
      return Response.json({ error: 'Service not found. Sync services first.' }, { status: 400 });
    }

    const updateData = {
      is_visible: is_visible !== undefined ? is_visible : existing[0].is_visible,
      is_bookable: is_bookable !== undefined ? is_bookable : existing[0].is_bookable,
      last_synced: new Date().toISOString()
    };

    await base44.asServiceRole.entities.ServicePreference.update(
      existing[0].id,
      updateData
    );

    return Response.json({ 
      success: true,
      updated: {
        service_id,
        ...updateData
      }
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});