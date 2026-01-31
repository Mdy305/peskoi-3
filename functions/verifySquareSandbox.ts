import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // OAuth configuration check
    const hasAppId = !!Deno.env.get('SQUARE_APPLICATION_ID');
    const hasAppSecret = !!Deno.env.get('SQUARE_APPLICATION_SECRET');
    const hasRedirectUri = !!Deno.env.get('SQUARE_REDIRECT_URL') || !!Deno.env.get('SQUARE_REDIRECT_URI');
    const environment = Deno.env.get('SQUARE_ENV') || 'production';

    const results = {
      configured: hasAppId && hasAppSecret && hasRedirectUri,
      has_app_id: hasAppId,
      has_app_secret: hasAppSecret,
      has_redirect_uri: hasRedirectUri,
      redirect_uri: Deno.env.get('SQUARE_REDIRECT_URL') || Deno.env.get('SQUARE_REDIRECT_URI'),
      environment: environment,
      errors: [],
      step1_env_vars: { status: 'pending', details: {} },
      step2_location_api: { status: 'pending', details: {} },
      step3_appointments_api: { status: 'pending', details: {} },
      step4_test_booking: { status: 'pending', details: {} },
      step5_webhook: { status: 'pending', details: {} },
      overall_status: 'CHECKING'
    };

    if (!hasAppId) results.errors.push('SQUARE_APPLICATION_ID secret not set');
    if (!hasAppSecret) results.errors.push('SQUARE_APPLICATION_SECRET secret not set');
    if (!hasRedirectUri) results.errors.push('SQUARE_REDIRECT_URI secret not set');

    // STEP 1: Verify Environment Variables
    console.log('STEP 1: Checking environment variables...');
    const squareToken = Deno.env.get('SQUARE_ACCESS_TOKEN') || Deno.env.get('Sandbox_Accesstoken');
    const squareLocationId = Deno.env.get('SQUARE_LOCATION_ID') || Deno.env.get('Sandbox_ApplicationID');
    
    // Detect sandbox mode - only if explicitly set
    const squareEnv = Deno.env.get('SQUARE_ENV');
    const isSandbox = squareEnv === 'sandbox';

    results.step1_env_vars.details = {
      access_token: squareToken ? 'SET' : 'MISSING',
      location_id: squareLocationId ? 'SET' : 'MISSING',
      detected_mode: isSandbox ? 'sandbox' : 'production',
      square_env_secret: squareEnv || 'not set (defaults to production)'
    };

    if (!squareToken || !squareLocationId) {
      results.step1_env_vars.status = 'FAILED';
      results.step1_env_vars.details.error = 'Missing required credentials';
      results.overall_status = 'BLOCKED';
      return Response.json(results);
    }

    results.step1_env_vars.status = 'PASSED';

    // STEP 2: Query Square Locations API
    console.log('STEP 2: Querying Square Locations API...');
    try {
      const baseUrl = isSandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';
      const locationsResponse = await fetch(`${baseUrl}/v2/locations`, {
        method: 'GET',
        headers: {
          'Square-Version': '2024-12-18',
          'Authorization': `Bearer ${squareToken}`,
          'Content-Type': 'application/json'
        }
      });

      if (!locationsResponse.ok) {
        const errorText = await locationsResponse.text();
        results.step2_location_api.status = 'FAILED';
        results.step2_location_api.details = {
          error: `API returned ${locationsResponse.status}`,
          message: errorText.substring(0, 200)
        };
        results.overall_status = 'BLOCKED';
        return Response.json(results);
      }

      const locationsData = await locationsResponse.json();
      const locations = locationsData.locations || [];

      if (locations.length === 0) {
        results.step2_location_api.status = 'FAILED';
        results.step2_location_api.details = { error: 'No locations found in sandbox' };
        results.overall_status = 'BLOCKED';
        return Response.json(results);
      }

      const matchingLocation = locations.find(loc => loc.id === squareLocationId);

      results.step2_location_api.status = 'PASSED';
      results.step2_location_api.details = {
        total_locations: locations.length,
        location_id_match: !!matchingLocation,
        location_name: matchingLocation?.name || locations[0]?.name
      };

      if (!matchingLocation) {
        results.step2_location_api.status = 'WARNING';
        results.step2_location_api.details.warning = 'Location ID mismatch - using first available';
      }

    } catch (error) {
      results.step2_location_api.status = 'FAILED';
      results.step2_location_api.details = { error: error.message };
      results.overall_status = 'BLOCKED';
      return Response.json(results);
    }

    // STEP 3: Query Appointments APIs
    console.log('STEP 3: Querying Appointments APIs...');
    try {
      // Check Services
      const servicesResponse = await base44.functions.invoke('squareGetServices', {});
      const services = servicesResponse.data?.services || [];

      // Check Team Members
      const teamResponse = await base44.functions.invoke('squareGetTeamMembers', {});
      const teamMembers = teamResponse.data?.team_members || [];

      // Check Availability
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const availabilityResponse = await base44.functions.invoke('squareGetAvailability', {
        start_date: tomorrow.toISOString().split('T')[0],
        service_duration_minutes: 60
      });
      const availability = availabilityResponse.data?.availability || [];

      results.step3_appointments_api.status = 'PASSED';
      results.step3_appointments_api.details = {
        services_count: services.length,
        team_members_count: teamMembers.length,
        availability_slots: availability.length
      };

      if (services.length === 0 || teamMembers.length === 0) {
        results.step3_appointments_api.status = 'WARNING';
        results.step3_appointments_api.details.warning = 'Services or team members empty';
      }

    } catch (error) {
      results.step3_appointments_api.status = 'FAILED';
      results.step3_appointments_api.details = { error: error.message };
      results.overall_status = 'BLOCKED';
      return Response.json(results);
    }

    // STEP 4: Create Test Booking
    console.log('STEP 4: Creating test booking...');
    try {
      const teamResponse = await base44.functions.invoke('squareGetTeamMembers', {});
      const teamMembers = teamResponse.data?.team_members || [];
      
      const servicesResponse = await base44.functions.invoke('squareGetServices', {});
      const services = servicesResponse.data?.services || [];

      if (teamMembers.length === 0 || services.length === 0) {
        results.step4_test_booking.status = 'SKIPPED';
        results.step4_test_booking.details = { reason: 'No team members or services available' };
      } else {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        tomorrow.setHours(14, 0, 0, 0);

        const testBookingResponse = await base44.functions.invoke('squareCreateBooking', {
          customer_name: 'PESKOI Test Verification',
          customer_email: 'test@peskoi.com',
          customer_phone: '+1234567890',
          service_variation_id: services[0].variations[0].id,
          team_member_id: teamMembers[0].id,
          start_at: tomorrow.toISOString(),
          customer_note: 'AUTOMATED TEST - Safe to delete'
        });

        if (testBookingResponse.data?.booking) {
          results.step4_test_booking.status = 'PASSED';
          results.step4_test_booking.details = {
            booking_id: testBookingResponse.data.booking.id,
            message: 'Test booking created successfully',
            note: 'Check Square sandbox dashboard to verify visibility'
          };
        } else {
          results.step4_test_booking.status = 'FAILED';
          results.step4_test_booking.details = { error: 'Booking creation returned no booking object' };
        }
      }

    } catch (error) {
      results.step4_test_booking.status = 'FAILED';
      results.step4_test_booking.details = { error: error.message };
    }

    // STEP 5: Webhook Status
    console.log('STEP 5: Checking webhook configuration...');
    results.step5_webhook.status = 'PENDING';
    results.step5_webhook.details = {
      message: 'Webhook verification requires manual testing',
      instructions: 'Create an appointment in Square sandbox and verify webhook reception',
      webhook_url: 'Check your deployed squareWebhook function URL'
    };

    // Determine Overall Status
    const allPassed = [
      results.step1_env_vars.status,
      results.step2_location_api.status,
      results.step3_appointments_api.status,
      results.step4_test_booking.status
    ].every(status => status === 'PASSED' || status === 'WARNING');

    if (allPassed) {
      results.overall_status = 'CONNECTED (SANDBOX)';
    } else {
      results.overall_status = 'BLOCKED';
    }

    return Response.json(results);

  } catch (error) {
    console.error('Verification error:', error);
    return Response.json({
      error: error.message,
      overall_status: 'BLOCKED'
    }, { status: 500 });
  }
});