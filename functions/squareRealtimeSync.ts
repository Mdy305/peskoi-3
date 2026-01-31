import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    // Verify webhook signature FIRST (before auth)
    const body = await req.text();
    const signature = req.headers.get('x-square-hmacsha256-signature');
    const webhookKey = Deno.env.get('SQUARE_WEBHOOK_SIGNATURE_KEY');

    if (!signature || !webhookKey) {
      console.error('Missing signature or webhook key');
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const encoder = new TextEncoder();
    const data = encoder.encode(webhookKey + body);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashBase64 = btoa(String.fromCharCode(...hashArray));

    if (hashBase64 !== signature) {
      console.error('Invalid webhook signature');
      return Response.json({ error: 'Invalid signature' }, { status: 401 });
    }

    const payload = JSON.parse(body);
    const eventType = payload.type;
    const eventData = payload.data?.object || {};

    console.log('Square webhook received:', eventType);

    // Handle booking events
    if (eventType.startsWith('booking.')) {
      const booking = eventData.booking;
      if (!booking) {
        return Response.json({ received: true });
      }

      const merchantId = payload.merchant_id;
      
      // Find connection for this merchant
      const connections = await base44.asServiceRole.entities.SquareConnection.filter({
        merchant_id: merchantId,
        status: 'active'
      });

      if (!connections || connections.length === 0) {
        console.log('No active connection for merchant:', merchantId);
        return Response.json({ received: true });
      }

      const connection = connections[0];

      // Sync booking to PESKOI
      const appointmentData = {
        merchant_id: merchantId,
        square_booking_id: booking.id,
        client_name: booking.customer_note || 'Square Customer',
        appointment_date: booking.start_at?.split('T')[0] || new Date().toISOString().split('T')[0],
        appointment_time: booking.start_at 
          ? new Date(booking.start_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
          : '12:00 PM',
        services: booking.appointment_segments?.map(s => s.service_variation_id) || [],
        duration_minutes: booking.appointment_segments?.[0]?.duration_minutes || 60,
        status: booking.status === 'ACCEPTED' ? 'confirmed' :
                booking.status === 'CANCELLED' ? 'cancelled' :
                booking.status === 'COMPLETED' ? 'completed' : 'scheduled',
        notes: `Synced from Square · ${eventType}`
      };

      // Check if appointment already exists
      const existing = await base44.asServiceRole.entities.Appointment.filter({
        square_booking_id: booking.id
      });

      if (existing && existing.length > 0) {
        // Update existing
        await base44.asServiceRole.entities.Appointment.update(existing[0].id, appointmentData);
        console.log('Updated appointment:', booking.id);

        // Trigger follow-up if completed
        if (appointmentData.status === 'completed') {
          try {
            await base44.asServiceRole.functions.invoke('aiGenerateFollowUp', {
              appointment_id: existing[0].id
            });
          } catch (followUpError) {
            console.error('Follow-up error:', followUpError);
          }
        }
      } else {
        // Create new
        const newAppt = await base44.asServiceRole.entities.Appointment.create(appointmentData);
        console.log('Created appointment:', booking.id);

        // Send confirmation if has contact info
        if (booking.customer_id && appointmentData.status !== 'cancelled') {
          try {
            // Fetch customer details from Square
            const customerResponse = await fetch(
              `${connection.is_sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'}/v2/customers/${booking.customer_id}`,
              {
                headers: {
                  'Authorization': `Bearer ${connection.access_token}`,
                  'Square-Version': '2024-12-18'
                }
              }
            );

            if (customerResponse.ok) {
              const customerData = await customerResponse.json();
              const customer = customerData.customer;

              if (customer.phone_number) {
                const confirmMessage = `Appointment confirmed! ${appointmentData.appointment_date} at ${appointmentData.appointment_time}. See you soon!`;
                
                await base44.asServiceRole.functions.invoke('sendSMS', {
                  phone_number: customer.phone_number,
                  message: confirmMessage
                });
              }
            }
          } catch (confError) {
            console.error('Confirmation error:', confError);
          }
        }
      }
    }

    // Handle customer events
    if (eventType.startsWith('customer.')) {
      const customer = eventData.customer;
      if (!customer) {
        return Response.json({ received: true });
      }

      const merchantId = payload.merchant_id;

      // Create or update CustomerProfile
      const existing = await base44.asServiceRole.entities.CustomerProfile.filter({
        merchant_id: merchantId,
        square_customer_id: customer.id
      });

      const profileData = {
        merchant_id: merchantId,
        square_customer_id: customer.id,
        preferences: existing[0]?.preferences || {},
        tags: existing[0]?.tags || [],
        notes: existing[0]?.notes || []
      };

      if (existing && existing.length > 0) {
        await base44.asServiceRole.entities.CustomerProfile.update(existing[0].id, profileData);
      } else {
        await base44.asServiceRole.entities.CustomerProfile.create(profileData);
      }

      console.log('Synced customer:', customer.id);
    }

    return Response.json({ 
      received: true, 
      event: eventType,
      synced: true 
    });

  } catch (error) {
    console.error('Real-time sync error:', error);
    return Response.json({ 
      error: error.message,
      received: true 
    }, { status: 500 });
  }
});