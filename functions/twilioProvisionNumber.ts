import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

const TWILIO_ACCOUNT_SID = Deno.env.get('TWILIO_ACCOUNT_SID');
const TWILIO_AUTH_TOKEN = Deno.env.get('TWILIO_ACCOUNT_SECRET');

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { business_id, area_code } = await req.json();

    // Fetch business
    const business = await base44.entities.Business.get(business_id);
    if (!business) {
      return Response.json({ error: 'Business not found' }, { status: 404 });
    }

    // Check if already has number
    if (business.twilio_phone_number) {
      return Response.json({
        success: true,
        phone_number: business.twilio_phone_number,
        message: 'Phone number already configured'
      });
    }

    // Search for available number
    const searchUrl = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/AvailablePhoneNumbers/US/Local.json?AreaCode=${area_code || '415'}&VoiceEnabled=true&SmsCapable=true`;
    
    const searchRes = await fetch(searchUrl, {
      headers: {
        'Authorization': 'Basic ' + btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`)
      }
    });

    if (!searchRes.ok) {
      throw new Error('Failed to search for available numbers');
    }

    const searchData = await searchRes.json();
    if (!searchData.available_phone_numbers || searchData.available_phone_numbers.length === 0) {
      return Response.json({ error: 'No available numbers found' }, { status: 400 });
    }

    const selectedNumber = searchData.available_phone_numbers[0].phone_number;

    // Purchase number
    const purchaseUrl = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/IncomingPhoneNumbers.json`;
    const purchaseRes = await fetch(purchaseUrl, {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + btoa(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`),
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({
        PhoneNumber: selectedNumber,
        VoiceUrl: `${Deno.env.get('Production_URL')}/api/functions/lolaVoiceCall`,
        VoiceMethod: 'POST',
        SmsUrl: `${Deno.env.get('Production_URL')}/api/functions/lolaSmsHandler`,
        SmsMethod: 'POST',
        FriendlyName: business.business_name
      })
    });

    if (!purchaseRes.ok) {
      const error = await purchaseRes.text();
      throw new Error(`Failed to purchase number: ${error}`);
    }

    const purchaseData = await purchaseRes.json();

    // Update business with new number
    await base44.entities.Business.update(business_id, {
      twilio_phone_number: selectedNumber
    });

    // Log
    await base44.entities.AuditLog.create({
      merchant_id: business.merchant_id,
      action_type: 'configuration_updated',
      actor: user.email,
      actor_role: user.role,
      parameters: { twilio_number: selectedNumber },
      outcome: 'success',
      timestamp: new Date().toISOString()
    });

    return Response.json({
      success: true,
      phone_number: selectedNumber,
      sid: purchaseData.sid,
      message: 'Phone number provisioned successfully'
    });

  } catch (error) {
    console.error('Twilio provision error:', error);
    return Response.json({ 
      error: error.message || 'Failed to provision phone number'
    }, { status: 500 });
  }
});