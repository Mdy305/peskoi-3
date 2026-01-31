import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { verifyApprovalToken, isWriteAction } from './brain/approvalToken.ts';
import { Client as SquareClient } from 'npm:square@39.1.0';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { approvalToken } = await req.json();

    if (!approvalToken) {
      return Response.json({ error: 'Approval token required' }, { status: 400 });
    }

    // Verify token
    const verification = verifyApprovalToken(
      approvalToken,
      user.email, // tenantId
      user.id     // userId
    );

    if (!verification.valid) {
      // Log failed approval attempt
      await base44.asServiceRole.functions.invoke('auditLogger', {
        merchant_id: user.email,
        action_type: 'approval_rejected',
        actor_email: user.email,
        actor_role: user.role,
        approval_token: approvalToken,
        status: 'failed',
        error_message: verification.error,
        timestamp: new Date().toISOString()
      });

      return Response.json({
        success: false,
        error: verification.error
      }, { status: 403 });
    }

    const { proposal } = verification;

    // Verify action is a write action
    if (!isWriteAction(proposal.action)) {
      return Response.json({
        success: false,
        error: 'Action does not require approval'
      }, { status: 400 });
    }

    // Execute action based on type
    let result;
    switch (proposal.action) {
      case 'bookAppointment':
        result = await executeBooking(proposal.parameters, base44, user);
        break;
      
      case 'cancelBooking':
        result = await executeCancellation(proposal.parameters, base44, user);
        break;
      
      case 'sendMessage':
        result = await executeSendMessage(proposal.parameters, base44, user);
        break;
      
      case 'createCustomer':
        result = await executeCreateCustomer(proposal.parameters, base44, user);
        break;
      
      default:
        return Response.json({
          success: false,
          error: 'Unknown action type'
        }, { status: 400 });
    }

    // Log execution
    await logExecution(proposal, result, base44, user);

    return Response.json({
      success: true,
      result,
      executedAt: new Date().toISOString()
    });

  } catch (error) {
    console.error('Execution error:', error);
    
    // Log failed execution
    try {
      await base44.asServiceRole.functions.invoke('auditLogger', {
        merchant_id: user?.email || 'unknown',
        action_type: 'approval_granted',
        actor_email: user?.email || 'unknown',
        actor_role: user?.role || 'user',
        status: 'failed',
        error_message: error.message,
        timestamp: new Date().toISOString()
      });
    } catch (logError) {
      console.error('Failed to log error:', logError);
    }

    return Response.json({
      success: false,
      error: error.message
    }, { status: 500 });
  }
});

async function executeBooking(params: any, base44: any, user: any) {
  const connections = await base44.entities.SquareConnection.filter({ status: 'active' });
  if (connections.length === 0) {
    throw new Error('Square not connected');
  }

  const connection = connections[0];
  const square = new SquareClient({
    accessToken: connection.access_token,
    environment: connection.is_sandbox ? 'sandbox' : 'production'
  });

  const booking = {
    startAt: params.startAt,
    locationId: connection.location_id,
    customerId: params.customerId,
    customerNote: params.notes || 'Booked via PESKOI',
    appointmentSegments: [{
      durationMinutes: params.durationMinutes,
      serviceVariationId: params.serviceVariationId,
      teamMemberId: params.teamMemberId,
      serviceVariationVersion: params.serviceVariationVersion
    }]
  };

  const bookingRes = await square.bookingsApi.createBooking({ booking });
  const createdBooking = bookingRes.result.booking;

  // Store locally
  await base44.asServiceRole.entities.Appointment.create({
    merchant_id: connection.merchant_id,
    square_booking_id: createdBooking.id,
    client_name: params.customerName,
    client_phone: params.customerPhone,
    client_email: params.customerEmail,
    stylist: params.teamMemberName,
    appointment_date: new Date(createdBooking.startAt).toISOString().split('T')[0],
    appointment_time: new Date(createdBooking.startAt).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }),
    services: [params.serviceName],
    status: 'confirmed',
    notes: 'Approved booking via PESKOI Brain'
  });

  return {
    bookingId: createdBooking.id,
    startAt: createdBooking.startAt,
    status: 'confirmed'
  };
}

async function executeCancellation(params: any, base44: any, user: any) {
  const connections = await base44.entities.SquareConnection.filter({ status: 'active' });
  if (connections.length === 0) {
    throw new Error('Square not connected');
  }

  const connection = connections[0];
  const square = new SquareClient({
    accessToken: connection.access_token,
    environment: connection.is_sandbox ? 'sandbox' : 'production'
  });

  await square.bookingsApi.cancelBooking(params.bookingId, {
    bookingVersion: params.bookingVersion
  });

  // Update local record
  const localAppointments = await base44.asServiceRole.entities.Appointment.filter({
    square_booking_id: params.bookingId
  });

  if (localAppointments.length > 0) {
    await base44.asServiceRole.entities.Appointment.update(localAppointments[0].id, {
      status: 'cancelled'
    });
  }

  return {
    bookingId: params.bookingId,
    status: 'cancelled'
  };
}

async function executeSendMessage(params: any, base44: any, user: any) {
  await base44.asServiceRole.entities.ConversationMessage.create({
    merchant_id: params.merchantId,
    square_customer_id: params.customerId,
    channel: params.channel || 'web',
    direction: 'outbound',
    content: params.message,
    sent_at: new Date().toISOString(),
    read: true
  });

  return {
    sent: true,
    channel: params.channel,
    recipientId: params.customerId
  };
}

async function executeCreateCustomer(params: any, base44: any, user: any) {
  const connections = await base44.entities.SquareConnection.filter({ status: 'active' });
  if (connections.length === 0) {
    throw new Error('Square not connected');
  }

  const connection = connections[0];
  const square = new SquareClient({
    accessToken: connection.access_token,
    environment: connection.is_sandbox ? 'sandbox' : 'production'
  });

  const customerRes = await square.customersApi.createCustomer({
    givenName: params.givenName,
    familyName: params.familyName,
    emailAddress: params.email,
    phoneNumber: params.phone
  });

  return {
    customerId: customerRes.result.customer.id,
    created: true
  };
}

async function logExecution(proposal: any, result: any, base44: any, user: any) {
  let actionType = 'approval_granted';
  let targetEntity = null;

  if (proposal.action === 'bookAppointment') {
    actionType = 'booking_created';
    targetEntity = result.bookingId;
  } else if (proposal.action === 'cancelBooking') {
    actionType = 'booking_cancelled';
    targetEntity = result.bookingId;
  } else if (proposal.action === 'sendMessage') {
    actionType = 'message_sent';
    targetEntity = result.recipientId;
  } else if (proposal.action === 'createCustomer') {
    actionType = 'customer_created';
    targetEntity = result.customerId;
  }

  await base44.asServiceRole.functions.invoke('auditLogger', {
    merchant_id: proposal.parameters?.merchantId || user.email,
    action_type: actionType,
    actor_email: user.email,
    actor_role: user.role,
    target_entity: targetEntity,
    action_details: proposal.parameters,
    reasoning: proposal.reasoning,
    status: 'success',
    timestamp: new Date().toISOString()
  });
}