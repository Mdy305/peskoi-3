import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get active Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox
      ? 'https://connect.squareupsandbox.com'
      : 'https://connect.squareup.com';

    // Fetch services from Square
    const catalogResponse = await fetch(
      `${baseUrl}/v2/catalog/list?types=ITEM`,
      {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Square-Version': '2024-12-18'
        }
      }
    );

    if (!catalogResponse.ok) {
      return Response.json({ error: 'Failed to fetch Square services' }, { status: 500 });
    }

    const catalogData = await catalogResponse.json();
    const services = catalogData.objects || [];

    // Get existing preferences
    const existingPrefs = await base44.asServiceRole.entities.ServicePreference.filter({
      created_by: user.email
    });

    const existingIds = new Set(existingPrefs.map(p => p.square_service_id));
    const currentIds = new Set(services.map(s => s.id));

    // Create preferences for new services
    const newServices = [];
    for (const service of services) {
      if (!existingIds.has(service.id)) {
        await base44.asServiceRole.entities.ServicePreference.create({
          square_service_id: service.id,
          service_name: service.item_data?.name || 'Unnamed Service',
          is_visible: true,
          is_bookable: true,
          last_synced: new Date().toISOString(),
          created_by: user.email
        });
        newServices.push(service.id);
      } else {
        // Update last_synced for existing
        const existing = existingPrefs.find(p => p.square_service_id === service.id);
        if (existing) {
          await base44.asServiceRole.entities.ServicePreference.update(existing.id, {
            service_name: service.item_data?.name || existing.service_name,
            last_synced: new Date().toISOString()
          });
        }
      }
    }

    // Remove preferences for deleted services
    const deletedServices = [];
    for (const pref of existingPrefs) {
      if (!currentIds.has(pref.square_service_id)) {
        await base44.asServiceRole.entities.ServicePreference.delete(pref.id);
        deletedServices.push(pref.square_service_id);
      }
    }

    return Response.json({
      success: true,
      synced: services.length,
      new_services: newServices.length,
      deleted_services: deletedServices.length
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});