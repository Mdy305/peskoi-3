import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

/**
 * Automatic Square Staff Availability Sync
 * - Checks if availability data is missing or outdated
 * - Syncs from Square if needed
 * - Re-evaluates existing appointments against updated availability
 */
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Verify Square OAuth connection
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        status: 'BLOCKED',
        error: 'Square not connected'
      }, { status: 403 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    // Check last sync timestamp
    const lastSync = connection.last_sync ? new Date(connection.last_sync) : null;
    const now = new Date();
    const syncIntervalMinutes = 15; // Sync every 15 minutes
    const needsSync = !lastSync || (now - lastSync) > (syncIntervalMinutes * 60 * 1000);

    const report = {
      sync_triggered: needsSync,
      availability_data: [],
      appointments_checked: 0,
      conflicts_found: 0,
      conflicts: []
    };

    if (!needsSync) {
      return Response.json({
        status: 'SKIPPED',
        message: 'Availability data is current',
        last_sync: lastSync,
        report
      });
    }

    // SYNC AVAILABILITY FROM SQUARE
    console.log('Syncing availability from Square...');
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const startDate = tomorrow.toISOString().split('T')[0];
    const endDate = new Date(tomorrow.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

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

    if (!availabilityResponse.ok) {
      return Response.json({
        status: 'FAILED',
        error: 'Failed to fetch availability from Square'
      }, { status: 500 });
    }

    const availabilityData = await availabilityResponse.json();
    const slots = availabilityData.availabilities || [];

    report.availability_data = slots.map(slot => ({
      start_at: slot.start_at,
      team_member_id: slot.location_id,
      duration_minutes: slot.appointment_segments?.[0]?.duration_minutes
    }));

    // Update connection last_sync timestamp
    await base44.asServiceRole.entities.SquareConnection.update(connection.id, {
      last_sync: now.toISOString()
    });

    // RE-EVALUATE EXISTING APPOINTMENTS
    console.log('Re-evaluating existing appointments...');
    const upcomingAppointments = await base44.entities.Appointment.filter({
      status: 'scheduled',
      appointment_date: { $gte: startDate }
    });

    report.appointments_checked = upcomingAppointments.length;

    // Build availability map for quick lookup
    const availabilityMap = {};
    slots.forEach(slot => {
      const key = `${slot.start_at}_${slot.location_id}`;
      availabilityMap[key] = true;
    });

    // Check each appointment against availability
    for (const apt of upcomingAppointments) {
      const aptDateTime = `${apt.appointment_date}T${apt.appointment_time}`;
      const key = `${aptDateTime}_${apt.stylist || connection.location_id}`;

      if (!availabilityMap[key]) {
        report.conflicts_found++;
        report.conflicts.push({
          appointment_id: apt.id,
          client_name: apt.client_name,
          scheduled_time: `${apt.appointment_date} ${apt.appointment_time}`,
          reason: 'Staff no longer available at this time'
        });

        // Log conflict as system event
        await base44.asServiceRole.entities.Appointment.create({
          client_name: 'SYSTEM',
          services: ['availability_conflict'],
          appointment_date: new Date().toISOString().split('T')[0],
          appointment_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
          status: 'completed',
          notes: `Conflict detected: ${apt.client_name} - ${apt.appointment_date} ${apt.appointment_time}`,
          square_booking_id: `conflict_${Date.now()}`
        });
      }
    }

    // Log successful sync
    await base44.asServiceRole.entities.Appointment.create({
      client_name: 'SYSTEM',
      services: ['availability_sync'],
      appointment_date: new Date().toISOString().split('T')[0],
      appointment_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
      status: 'completed',
      notes: `Availability synced · ${slots.length} slots · ${report.conflicts_found} conflicts`,
      square_booking_id: `sync_${Date.now()}`
    });

    return Response.json({
      status: 'SUCCESS',
      message: 'Availability synchronized and appointments re-evaluated',
      report
    });

  } catch (error) {
    console.error('Availability sync error:', error);
    return Response.json({
      status: 'FAILED',
      error: error.message
    }, { status: 500 });
  }
});