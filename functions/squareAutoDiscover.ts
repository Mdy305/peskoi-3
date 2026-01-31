import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

/**
 * PESKOI™ Auto-Discovery Engine
 * Activates ONLY after Square OAuth success
 * Discovers: locations, services, staff, availability, products, policies
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // ENTRY CONDITION — Verify OAuth exists
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        status: 'BLOCKED',
        reason: 'OAuth not completed',
        message: 'Square OAuth must be authorized first'
      }, { status: 403 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    const report = {
      step1_locations: { status: 'pending', data: [] },
      step2_services: { status: 'pending', data: [] },
      step3_staff: { status: 'pending', data: [] },
      step4_availability: { status: 'pending', data: [] },
      step5_products: { status: 'pending', data: [] },
      step6_policies: { status: 'pending', data: {} },
      step7_validation: { status: 'pending', critical_items: {} },
      step8_system_status: 'BLOCKED'
    };

    // STEP 1 — LOCATION DISCOVERY
    console.log('STEP 1: Discovering locations...');
    try {
      const locationsResponse = await fetch(`${baseUrl}/v2/locations`, {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        }
      });

      if (!locationsResponse.ok) {
        report.step1_locations.status = 'FAILED';
        report.step1_locations.error = 'API error';
        return Response.json({ report, status: 'BLOCKED' });
      }

      const locationsData = await locationsResponse.json();
      const locations = locationsData.locations || [];

      if (locations.length === 0) {
        report.step1_locations.status = 'FAILED';
        report.step1_locations.error = 'No locations found';
        return Response.json({ report, status: 'BLOCKED' });
      }

      report.step1_locations.data = locations.map(loc => ({
        id: loc.id,
        name: loc.name,
        timezone: loc.timezone,
        address: loc.address
      }));
      report.step1_locations.status = 'PASSED';
      report.step1_locations.count = locations.length;

      // Auto-select if single location, otherwise user must choose
      if (locations.length === 1 && !connection.location_id) {
        await base44.entities.SquareConnection.update(connection.id, {
          location_id: locations[0].id,
          location_name: locations[0].name
        });
      }

    } catch (error) {
      report.step1_locations.status = 'FAILED';
      report.step1_locations.error = error.message;
      return Response.json({ report, status: 'BLOCKED' });
    }

    // STEP 2 — SERVICE DISCOVERY
    console.log('STEP 2: Discovering services...');
    try {
      const servicesResponse = await fetch(`${baseUrl}/v2/catalog/list?types=ITEM`, {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        }
      });

      if (!servicesResponse.ok) {
        report.step2_services.status = 'FAILED';
        return Response.json({ report, status: 'BLOCKED' });
      }

      const servicesData = await servicesResponse.json();
      const services = (servicesData.objects || [])
        .filter(obj => obj.type === 'ITEM')
        .filter(item => {
          // Ignore services with no duration
          const hasValidVariation = item.item_data.variations?.some(v => 
            v.item_variation_data?.service_duration
          );
          return hasValidVariation;
        })
        .map(item => ({
          id: item.id,
          name: item.item_data.name,
          description: item.item_data.description,
          category: item.item_data.category_id,
          variations: (item.item_data.variations || []).map(v => ({
            id: v.id,
            name: v.item_variation_data.name,
            price: v.item_variation_data.price_money?.amount || 0,
            duration_minutes: v.item_variation_data.service_duration || 60
          }))
        }));

      if (services.length === 0) {
        report.step2_services.status = 'FAILED';
        report.step2_services.error = 'No services configured in Square';
        return Response.json({ report, status: 'BLOCKED' });
      }

      report.step2_services.data = services;
      report.step2_services.status = 'PASSED';
      report.step2_services.count = services.length;

    } catch (error) {
      report.step2_services.status = 'FAILED';
      report.step2_services.error = error.message;
      return Response.json({ report, status: 'BLOCKED' });
    }

    // STEP 3 — STAFF DISCOVERY
    console.log('STEP 3: Discovering staff...');
    try {
      const staffResponse = await fetch(`${baseUrl}/v2/team-members/search`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        },
        body: JSON.stringify({
          query: {
            filter: {
              location_ids: [connection.location_id],
              status: 'ACTIVE'
            }
          }
        })
      });

      if (!staffResponse.ok) {
        report.step3_staff.status = 'FAILED';
        return Response.json({ report, status: 'PARTIALLY_CONNECTED' });
      }

      const staffData = await staffResponse.json();
      const staff = (staffData.team_members || []).map(member => ({
        id: member.id,
        name: `${member.given_name || ''} ${member.family_name || ''}`.trim(),
        email: member.email_address,
        phone: member.phone_number,
        status: member.status
      }));

      report.step3_staff.data = staff;
      report.step3_staff.status = staff.length > 0 ? 'PASSED' : 'WARNING';
      report.step3_staff.count = staff.length;

      if (staff.length === 0) {
        report.step3_staff.warning = 'No staff members found';
      }

    } catch (error) {
      report.step3_staff.status = 'FAILED';
      report.step3_staff.error = error.message;
    }

    // STEP 4 — AVAILABILITY VERIFICATION
    console.log('STEP 4: Verifying availability...');
    try {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const startDate = tomorrow.toISOString().split('T')[0];
      const endDate = new Date(tomorrow.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const availabilityResponse = await fetch(`${baseUrl}/v2/bookings/availability/search`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        },
        body: JSON.stringify({
          query: {
            filter: {
              location_id: connection.location_id,
              start_at_range: {
                start_at: `${startDate}T00:00:00Z`,
                end_at: `${endDate}T23:59:59Z`
              }
            }
          }
        })
      });

      if (availabilityResponse.ok) {
        const availabilityData = await availabilityResponse.json();
        const slots = availabilityData.availabilities || [];
        
        report.step4_availability.data = slots.slice(0, 10); // Sample
        report.step4_availability.status = slots.length > 0 ? 'PASSED' : 'WARNING';
        report.step4_availability.count = slots.length;

        if (slots.length === 0) {
          report.step4_availability.warning = 'No availability found - check Square schedules';
        }
      } else {
        report.step4_availability.status = 'WARNING';
        report.step4_availability.warning = 'Could not verify availability';
      }

    } catch (error) {
      report.step4_availability.status = 'WARNING';
      report.step4_availability.error = error.message;
    }

    // STEP 5 — PRODUCT DISCOVERY (RETAIL)
    console.log('STEP 5: Discovering products...');
    try {
      const productsResponse = await fetch(`${baseUrl}/v2/catalog/list?types=ITEM`, {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        }
      });

      if (productsResponse.ok) {
        const productsData = await productsResponse.json();
        const products = (productsData.objects || [])
          .filter(obj => obj.type === 'ITEM')
          .filter(item => !item.item_data.variations?.some(v => v.item_variation_data?.service_duration))
          .map(item => ({
            id: item.id,
            name: item.item_data.name,
            category: item.item_data.category_id,
            price: item.item_data.variations?.[0]?.item_variation_data?.price_money?.amount || 0
          }));

        report.step5_products.data = products;
        report.step5_products.status = 'PASSED';
        report.step5_products.count = products.length;
      } else {
        report.step5_products.status = 'SKIPPED';
      }

    } catch (error) {
      report.step5_products.status = 'SKIPPED';
    }

    // STEP 6 — POLICY DISCOVERY
    console.log('STEP 6: Extracting policies...');
    try {
      const businessResponse = await fetch(`${baseUrl}/v2/locations/${connection.location_id}`, {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        }
      });

      if (businessResponse.ok) {
        const businessData = await businessResponse.json();
        report.step6_policies.data = {
          cancellation_policy: businessData.location?.business_hours || 'Not configured',
          location_name: businessData.location?.name
        };
        report.step6_policies.status = 'PASSED';
      } else {
        report.step6_policies.status = 'SKIPPED';
      }

    } catch (error) {
      report.step6_policies.status = 'SKIPPED';
    }

    // STEP 7 — DATA CONSISTENCY CHECK
    console.log('STEP 7: Validating data consistency...');
    const criticalItems = {
      locations: report.step1_locations.count > 0,
      services: report.step2_services.count > 0,
      staff: report.step3_staff.count > 0,
      availability: report.step4_availability.count > 0
    };

    report.step7_validation.critical_items = criticalItems;
    
    const allCriticalPassed = Object.values(criticalItems).every(v => v === true);

    if (!allCriticalPassed) {
      report.step7_validation.status = 'FAILED';
      report.step7_validation.missing = Object.keys(criticalItems).filter(k => !criticalItems[k]);
      report.step8_system_status = 'PARTIALLY_CONNECTED';
      
      return Response.json({ 
        report, 
        status: 'PARTIALLY_CONNECTED',
        message: 'System partially connected - fix missing items in Square'
      });
    }

    report.step7_validation.status = 'PASSED';

    // STEP 8 — ACTIVATE SYSTEM
    console.log('STEP 8: Activating system...');
    report.step8_system_status = 'CONNECTED';

    await base44.entities.SquareConnection.update(connection.id, {
      last_sync: new Date().toISOString()
    });

    return Response.json({
      report,
      status: 'CONNECTED',
      message: 'PESKOI™ fully activated'
    });

  } catch (error) {
    console.error('Auto-discovery error:', error);
    return Response.json({
      error: error.message,
      status: 'BLOCKED'
    }, { status: 500 });
  }
});