import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get OAuth connection (using service role)
    const allConnections = await base44.asServiceRole.entities.SquareConnection.filter({
      status: 'active'
    });

    if (allConnections.length === 0) {
      await base44.asServiceRole.entities.Appointment.create({
        client_name: 'SYSTEM',
        services: ['sync_error'],
        appointment_date: new Date().toISOString().split('T')[0],
        appointment_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
        status: 'cancelled',
        notes: 'Square sync blocked - OAuth not connected',
        square_booking_id: `sync_error_${Date.now()}`
      });

      return Response.json({ 
        success: false, 
        error: 'OAuth not connected',
        events_logged: 1
      });
    }

    // Use first active connection (in multi-tenant, this would be per-user)
    const connection = allConnections[0];

    const events = [];
    let errors = 0;
    let success = 0;

    // Sync Services
    try {
      const servicesResponse = await base44.functions.invoke('squareGetServices', {});
      const services = servicesResponse.data?.services || [];
      
      if (services.length > 0) {
        success++;
        events.push({
          type: 'sync_success',
          message: `Services synchronized · ${services.length} active`,
          data: { count: services.length }
        });
      } else {
        errors++;
        events.push({
          type: 'sync_warning',
          message: 'Services synchronized · No services found',
          data: { count: 0 }
        });
      }
    } catch (error) {
      errors++;
      events.push({
        type: 'sync_error',
        message: `Services sync failed · ${error.message}`,
        data: { error: error.message }
      });
    }

    // Sync Team Members
    try {
      const teamResponse = await base44.functions.invoke('squareGetTeamMembers', {});
      const teamMembers = teamResponse.data?.team_members || [];
      
      if (teamMembers.length > 0) {
        success++;
        events.push({
          type: 'sync_success',
          message: `Team synchronized · ${teamMembers.length} members`,
          data: { count: teamMembers.length }
        });
      } else {
        errors++;
        events.push({
          type: 'sync_warning',
          message: 'Team synchronized · No team members found',
          data: { count: 0 }
        });
      }
    } catch (error) {
      errors++;
      events.push({
        type: 'sync_error',
        message: `Team sync failed · ${error.message}`,
        data: { error: error.message }
      });
    }

    // Sync Availability (automatic with conflict detection)
    try {
      const availabilitySyncResponse = await base44.functions.invoke('squareSyncAvailability', {});
      const syncData = availabilitySyncResponse.data;
      
      if (syncData?.status === 'SUCCESS') {
        success++;
        const conflicts = syncData.report.conflicts_found;
        const conflictMsg = conflicts > 0 ? ` · ${conflicts} conflicts detected` : '';
        events.push({
          type: 'sync_success',
          message: `Availability synchronized · ${syncData.report.availability_data.length} slots${conflictMsg}`,
          data: { 
            slots: syncData.report.availability_data.length,
            conflicts: conflicts,
            appointments_checked: syncData.report.appointments_checked
          }
        });
      } else if (syncData?.status === 'SKIPPED') {
        events.push({
          type: 'sync_info',
          message: 'Availability current · No sync needed',
          data: { skipped: true }
        });
      } else {
        errors++;
        events.push({
          type: 'sync_error',
          message: `Availability sync failed · ${syncData?.error || 'Unknown error'}`,
          data: { error: syncData?.error }
        });
      }
    } catch (error) {
      errors++;
      events.push({
        type: 'sync_error',
        message: `Availability sync failed · ${error.message}`,
        data: { error: error.message }
      });
    }

    // Log each event as a real appointment record for Activity stream
    for (const event of events) {
      await base44.asServiceRole.entities.Appointment.create({
        client_name: 'SYSTEM',
        services: [event.type],
        appointment_date: new Date().toISOString().split('T')[0],
        appointment_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
        status: event.type === 'sync_error' ? 'cancelled' : 'completed',
        notes: event.message,
        square_booking_id: `sync_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
      });
    }

    return Response.json({
      success: true,
      mode: connection.is_sandbox ? 'sandbox' : 'production',
      events_processed: events.length,
      success_count: success,
      error_count: errors,
      events: events
    });

  } catch (error) {
    console.error('Background sync error:', error);
    return Response.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
});