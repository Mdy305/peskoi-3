import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

const COMMAND_PATTERNS = {
  status: /what'?s happening|status|anything broken|system|check/i,
  fix_square: /fix square|reconnect square|square issue|connection/i,
  booking_analysis: /why no bookings|optimize calendar|fill gaps|booking|appointments/i,
  diagnostics: /what'?s broken|diagnose|check system|issues|errors/i,
  help: /help|what can you do|commands/i
};

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { command } = await req.json();

    if (!command) {
      return Response.json({ 
        message: 'No command received.',
        action: null 
      });
    }

    // Detect command type
    let commandType = 'unknown';
    for (const [type, pattern] of Object.entries(COMMAND_PATTERNS)) {
      if (pattern.test(command)) {
        commandType = type;
        break;
      }
    }

    // Execute command logic
    switch (commandType) {
      case 'status':
        return await handleStatus(base44, user);
      
      case 'fix_square':
        return await handleFixSquare(base44, user);
      
      case 'booking_analysis':
        return await handleBookingAnalysis(base44, user);
      
      case 'diagnostics':
        return await handleDiagnostics(base44, user);
      
      case 'help':
        return Response.json({
          message: 'I can check system status, diagnose issues, analyze bookings, or fix Square connection.',
          action: null
        });
      
      default:
        return Response.json({
          message: 'Command not recognized. Try: "Status", "Fix Square", "Check bookings", or "Help".',
          action: null
        });
    }

  } catch (error) {
    console.error('Brain command error:', error);
    return Response.json({
      message: 'Unable to process command.',
      action: null
    }, { status: 500 });
  }
});

async function handleStatus(base44, user) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    status: 'active',
    created_by: user.email 
  });

  if (connections.length === 0) {
    return Response.json({
      message: 'Square is not connected. This blocks bookings and availability.',
      action: 'Connect Square'
    });
  }

  const connection = connections[0];
  const appointments = await base44.asServiceRole.entities.Appointment.filter(
    { merchant_id: connection.merchant_id },
    '-appointment_date',
    5
  );

  if (appointments.length === 0) {
    return Response.json({
      message: 'No recent appointments. Square is connected but idle.',
      action: null
    });
  }

  return Response.json({
    message: 'Everything is running normally. Square is connected and syncing.',
    action: null
  });
}

async function handleFixSquare(base44, user) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    created_by: user.email 
  });

  if (connections.length === 0) {
    return Response.json({
      message: 'Square is not connected. I can guide you through connecting it now.',
      action: 'Connect Square'
    });
  }

  const connection = connections[0];
  if (connection.status !== 'active') {
    return Response.json({
      message: 'Square authorization expired. Reconnect to restore sync.',
      action: 'Reconnect Square'
    });
  }

  return Response.json({
    message: 'Square connection is active. No issues detected.',
    action: null
  });
}

async function handleBookingAnalysis(base44, user) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    status: 'active',
    created_by: user.email 
  });

  if (connections.length === 0) {
    return Response.json({
      message: 'Cannot analyze bookings without Square connection.',
      action: 'Connect Square'
    });
  }

  const connection = connections[0];
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const appointments = await base44.asServiceRole.entities.Appointment.filter(
    { merchant_id: connection.merchant_id },
    '-appointment_date',
    20
  );

  const upcomingCount = appointments.filter(apt => {
    const aptDate = new Date(apt.appointment_date);
    return aptDate >= today;
  }).length;

  if (upcomingCount === 0) {
    return Response.json({
      message: 'No bookings scheduled. Check availability settings or reach out to recent clients.',
      action: 'Review Availability'
    });
  }

  return Response.json({
    message: `${upcomingCount} upcoming appointments. Booking flow is operational.`,
    action: null
  });
}

async function handleDiagnostics(base44, user) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({ 
    created_by: user.email 
  });

  const errors = await base44.asServiceRole.entities.ErrorLog.filter(
    {},
    '-timestamp',
    5
  );

  if (errors.length > 0 && !errors[0].resolved) {
    return Response.json({
      message: `Recent error detected: ${errors[0].code}. Impact: ${errors[0].user_impact}.`,
      action: 'View Details'
    });
  }

  if (connections.length === 0) {
    return Response.json({
      message: 'Square not connected. This is blocking core functionality.',
      action: 'Fix Now'
    });
  }

  return Response.json({
    message: 'No critical issues detected. System is operational.',
    action: null
  });
}