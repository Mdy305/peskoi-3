import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { 
      customer_id,
      customer_name,
      customer_email,
      customer_phone,
      service_variation_id,
      team_member_id,
      start_at,
      customer_note
    } = await req.json();

    // Get OAuth token
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        error: 'SYSTEM BLOCKED — Square OAuth not connected'
      }, { status: 403 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    // Create or get customer first if customer_id not provided
    let squareCustomerId = customer_id;
    
    if (!squareCustomerId && customer_email) {
      const customerSearchResponse = await fetch(`${baseUrl}/v2/customers/search`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        },
        body: JSON.stringify({
          query: {
            filter: {
              email_address: {
                exact: customer_email
              }
            }
          }
        })
      });

      if (customerSearchResponse.ok) {
        const customerData = await customerSearchResponse.json();
        if (customerData.customers && customerData.customers.length > 0) {
          squareCustomerId = customerData.customers[0].id;
        }
      }
    }

    // Create customer if not found
    if (!squareCustomerId) {
      const createCustomerResponse = await fetch(`${baseUrl}/v2/customers`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-12-18'
        },
        body: JSON.stringify({
          given_name: customer_name?.split(' ')[0] || customer_name,
          family_name: customer_name?.split(' ').slice(1).join(' ') || '',
          email_address: customer_email,
          phone_number: customer_phone
        })
      });

      if (createCustomerResponse.ok) {
        const customerData = await createCustomerResponse.json();
        squareCustomerId = customerData.customer.id;
      }
    }

    // CRITICAL: Check availability before creating booking
    const availabilityCheck = await fetch(`${baseUrl}/v2/bookings/availability/search`, {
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
            segment_filters: [
              {
                service_variation_id: service_variation_id,
                team_member_id_filter: team_member_id ? { any: [team_member_id] } : undefined
              }
            ],
            start_at_range: {
              start_at: new Date(new Date(start_at).getTime() - 60 * 60 * 1000).toISOString(),
              end_at: new Date(new Date(start_at).getTime() + 60 * 60 * 1000).toISOString()
            }
          }
        }
      })
    });

    if (!availabilityCheck.ok) {
      return Response.json({ error: 'Cannot verify availability. Please try again.' }, { status: 503 });
    }

    const availData = await availabilityCheck.json();
    const isAvailable = availData.availabilities?.some(slot => 
      new Date(slot.start_at).getTime() === new Date(start_at).getTime()
    );

    if (!isAvailable) {
      // Auto-detect and recover
      try {
        const recovery = await base44.asServiceRole.functions.invoke('errorDetector', {
          error: { message: 'Booking conflict', status: 409 },
          context: {
            service_variation_id,
            start_at,
            customer_phone
          },
          origin: 'square'
        });

        if (recovery.data?.recovery?.alternatives?.length > 0) {
          return Response.json({
            error: 'Time slot unavailable',
            alternatives: recovery.data.recovery.alternatives,
            suggestion: 'Here are similar available times'
          }, { status: 409 });
        }
      } catch (detectionError) {
        console.error('Error recovery failed:', detectionError);
      }

      return Response.json({ 
        error: 'BOOKING BLOCKED — Time slot no longer available. Please select another time.' 
      }, { status: 409 });
    }

    // Create booking ONLY after availability confirmed
    const bookingBody = {
      booking: {
        location_id: connection.location_id,
        customer_id: squareCustomerId,
        start_at: start_at,
        appointment_segments: [
          {
            service_variation_id: service_variation_id,
            team_member_id: team_member_id,
            duration_minutes: null // Square will use service default
          }
        ]
      }
    };

    if (customer_note) {
      bookingBody.booking.customer_note = customer_note;
    }

    const bookingResponse = await fetch(`${baseUrl}/v2/bookings`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${connection.access_token}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify(bookingBody)
    });

    if (!bookingResponse.ok) {
      const error = await bookingResponse.json();
      console.error('Square booking creation error:', error);
      return Response.json({
        error: 'Failed to create booking in Square',
        details: error
      }, { status: bookingResponse.status });
    }

    const bookingData = await bookingResponse.json();

    // Store reference in local DB for tracking
    await base44.asServiceRole.entities.Appointment.create({
      merchant_id: connection.merchant_id,
      client_name: customer_name,
      client_phone: customer_phone,
      client_email: customer_email,
      stylist: team_member_id,
      appointment_date: start_at.split('T')[0],
      appointment_time: new Date(start_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
      services: ['Square Booking'],
      duration_minutes: bookingData.booking.appointment_segments[0].duration_minutes,
      status: 'confirmed',
      notes: customer_note || '',
      square_booking_id: bookingData.booking.id
    });

    const booking = bookingData.booking;

    // Send immediate confirmation SMS
    if (customer_phone) {
      try {
        const business = await base44.asServiceRole.entities.Business.filter({
          merchant_id: connection.merchant_id
        });
        const businessName = business[0]?.business_name || 'Your appointment';
        
        const confirmMessage = `${businessName} confirmed! ${new Date(start_at).toLocaleDateString('en-US', { 
          month: 'short', 
          day: 'numeric' 
        })} at ${new Date(start_at).toLocaleTimeString('en-US', { 
          hour: 'numeric', 
          minute: '2-digit' 
        })}. See you soon!`;

        await base44.asServiceRole.functions.invoke('sendSMS', {
          phone_number: customer_phone,
          message: confirmMessage
        });
      } catch (smsError) {
        console.error('Failed to send confirmation SMS:', smsError);
      }
    }

    // Schedule reminder (24 hours before)
    const appointmentTime = new Date(start_at);
    const reminderTime = new Date(appointmentTime.getTime() - 24 * 60 * 60 * 1000);
    
    if (reminderTime > new Date() && customer_phone) {
      try {
        await base44.asServiceRole.entities.ScheduledCommunication.create({
          saas_client_id: null,
          customer_name: customer_name || 'Guest',
          customer_phone: customer_phone,
          customer_email: customer_email,
          communication_type: 'reminder',
          scheduled_for: reminderTime.toISOString(),
          message_content: `Reminder: Your appointment is tomorrow at ${new Date(start_at).toLocaleTimeString('en-US', { 
            hour: 'numeric', 
            minute: '2-digit' 
          })}. Looking forward to seeing you!`,
          channel: 'sms',
          status: 'pending'
        });
      } catch (scheduleError) {
        console.error('Failed to schedule reminder:', scheduleError);
      }
    }

    return Response.json({
      booking: booking,
      source: 'square',
      confirmation_sent: !!customer_phone
    });

  } catch (error) {
    console.error('Square booking error:', error);
    return Response.json({
      error: error.message || 'Failed to create booking'
    }, { status: 500 });
  }
});