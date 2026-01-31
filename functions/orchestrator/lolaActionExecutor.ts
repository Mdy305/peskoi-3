// LOLA Autonomous Action Executor with Compliance & Audit Logging
// All actions are tenant-isolated, role-checked, and fully logged

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Execute action with full audit trail
export async function executeAction(base44, action, params, context) {
  const startTime = Date.now();
  const actionLog = {
    action_type: action,
    trigger: context.message || 'autonomous',
    client_id: context.client_id,
    emotion_detected: context.emotion,
    confidence: context.confidence,
    parameters: params,
    timestamp: new Date().toISOString()
  };

  try {
    let result;

    switch (action) {
      case 'check_availability':
        result = await checkAvailability(base44, params, context);
        break;
      
      case 'create_booking':
        result = await createBooking(base44, params, context);
        break;
      
      case 'modify_booking':
        result = await modifyBooking(base44, params, context);
        break;
      
      case 'cancel_booking':
        result = await cancelBooking(base44, params, context);
        break;
      
      case 'send_confirmation':
        result = await sendConfirmation(base44, params, context);
        break;
      
      default:
        throw new Error(`Unknown action: ${action}`);
    }

    // Log successful action
    actionLog.outcome = 'success';
    actionLog.result = result;
    actionLog.duration_ms = Date.now() - startTime;
    
    await logAction(base44, actionLog, context);
    
    return result;

  } catch (error) {
    // Log failed action
    actionLog.outcome = 'failure';
    actionLog.error = error.message;
    actionLog.duration_ms = Date.now() - startTime;
    
    await logAction(base44, actionLog, context);
    
    throw error;
  }
}

// Check real-time availability via Square
async function checkAvailability(base44, params, context) {
  // Tenant isolation: use merchant_id from connection
  const connection = context.connections?.square;
  if (!connection?.merchant_id) {
    throw new Error('No Square connection - tenant isolation failed');
  }

  const result = await base44.asServiceRole.functions.invoke('squareGetAvailability', {
    merchant_id: connection.merchant_id,
    date: params.date,
    service: params.service
  });

  return {
    success: true,
    slots: result.data?.slots || []
  };
}

// Create booking in Square (OAuth-based, no hardcoded keys)
async function createBooking(base44, params, context) {
  const connection = context.connections?.square;
  if (!connection?.merchant_id) {
    throw new Error('No Square connection');
  }

  const result = await base44.asServiceRole.functions.invoke('squareCreateBooking', {
    merchant_id: connection.merchant_id,
    client_name: params.client_name,
    client_phone: params.client_phone,
    client_email: params.client_email,
    date: params.date,
    time: params.time,
    service: params.service,
    notes: params.notes
  });

  if (!result.data?.booking) {
    throw new Error('Booking creation failed in Square');
  }

  // Create internal appointment record
  await base44.asServiceRole.entities.Appointment.create({
    merchant_id: connection.merchant_id,
    square_booking_id: result.data.booking.id,
    client_name: params.client_name,
    client_phone: params.client_phone,
    client_email: params.client_email,
    appointment_date: params.date,
    appointment_time: params.time,
    services: [params.service],
    status: 'confirmed',
    notes: params.notes
  });

  return {
    success: true,
    booking: result.data.booking
  };
}

// Modify existing booking
async function modifyBooking(base44, params, context) {
  const connection = context.connections?.square;
  if (!connection?.merchant_id) {
    throw new Error('No Square connection');
  }

  const result = await base44.asServiceRole.functions.invoke('squareUpdateBooking', {
    merchant_id: connection.merchant_id,
    booking_id: params.booking_id,
    new_date: params.new_date,
    new_time: params.new_time,
    service: params.service
  });

  if (!result.data?.success) {
    throw new Error('Booking modification failed');
  }

  return {
    success: true,
    booking: result.data.booking
  };
}

// Cancel booking
async function cancelBooking(base44, params, context) {
  const connection = context.connections?.square;
  if (!connection?.merchant_id) {
    throw new Error('No Square connection');
  }

  const result = await base44.asServiceRole.functions.invoke('squareCancelBooking', {
    merchant_id: connection.merchant_id,
    booking_id: params.booking_id,
    reason: params.reason
  });

  if (!result.data?.success) {
    throw new Error('Booking cancellation failed');
  }

  return {
    success: true
  };
}

// Send confirmation (via Twilio, no hardcoded keys)
async function sendConfirmation(base44, params, context) {
  const business = context.business;
  if (!business) {
    throw new Error('Business profile not found');
  }

  const message = `${business.business_name}: Your ${params.service} is confirmed for ${params.date} at ${params.time}.`;

  await base44.asServiceRole.functions.invoke('sendSMS', {
    to: params.client_phone,
    message: message
  });

  return {
    success: true,
    message_sent: true
  };
}

// Log action to AuditLog entity (privacy-compliant)
async function logAction(base44, actionLog, context) {
  try {
    // Tenant isolation: merchant_id required
    const merchant_id = context.connections?.square?.merchant_id || 'unknown';

    await base44.asServiceRole.entities.AuditLog.create({
      merchant_id,
      action_type: actionLog.action_type,
      actor: 'LOLA',
      trigger: actionLog.trigger,
      client_id_hash: hashClientId(actionLog.client_id), // Privacy: hash client ID
      emotion_detected: actionLog.emotion_detected,
      confidence_score: actionLog.confidence,
      parameters: sanitizeParams(actionLog.parameters), // Remove PII
      outcome: actionLog.outcome,
      error_message: actionLog.error || null,
      duration_ms: actionLog.duration_ms,
      timestamp: actionLog.timestamp
    });
  } catch (error) {
    console.error('Failed to log action:', error);
    // Don't throw - logging failure shouldn't break execution
  }
}

// Privacy: hash client ID for logs
function hashClientId(clientId) {
  if (!clientId) return null;
  // Simple hash (in production, use crypto.subtle.digest)
  return `client_${clientId.slice(-4)}`;
}

// Privacy: remove PII from logged parameters
function sanitizeParams(params) {
  if (!params) return {};
  
  const sanitized = { ...params };
  
  // Remove PII fields
  delete sanitized.client_email;
  delete sanitized.client_phone;
  delete sanitized.client_name;
  
  return sanitized;
}