import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const {
      merchant_id,
      action_type,
      target_entity,
      action_details,
      square_request_id,
      approval_token,
      reasoning,
      status = 'success',
      error_message
    } = body;

    if (!merchant_id || !action_type) {
      return Response.json({ 
        error: 'merchant_id and action_type required' 
      }, { status: 400 });
    }

    // Get IP and user agent from request
    const ip_address = req.headers.get('x-forwarded-for') || 
                      req.headers.get('cf-connecting-ip') || 
                      'unknown';
    const user_agent = req.headers.get('user-agent') || 'unknown';

    // Create audit log entry
    const auditLog = await base44.asServiceRole.entities.AuditLog.create({
      merchant_id,
      action_type,
      actor_email: user.email,
      actor_role: user.role,
      target_entity,
      action_details,
      square_request_id,
      approval_token,
      reasoning,
      status,
      error_message,
      ip_address,
      user_agent,
      timestamp: new Date().toISOString()
    });

    return Response.json({ 
      success: true,
      audit_log_id: auditLog.id 
    });

  } catch (error) {
    console.error('Audit logging error:', error);
    return Response.json({ 
      error: error.message 
    }, { status: 500 });
  }
});