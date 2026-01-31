import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { client_id, phone_number, message, link } = await req.json();

    let phone = phone_number;

    // If client_id provided, get phone from Square
    if (client_id && !phone) {
      const customersRes = await base44.functions.invoke('squareGetCustomers', {});
      const customer = customersRes.data?.customers?.find(c => c.id === client_id);
      phone = customer?.phone_number;
    }

    if (!phone || !message) {
      return Response.json({ error: 'phone and message required' }, { status: 400 });
    }

    const twilioAccountSid = Deno.env.get('TWILIO_ACCOUNT_SID');
    const twilioAuthToken = Deno.env.get('TWILIO_ACCOUNT_SECRET');
    const twilioPhone = Deno.env.get('TWILIO_PHONE_NUMBER');

    if (!twilioAccountSid || !twilioAuthToken || !twilioPhone) {
      return Response.json({ error: 'Twilio not configured' }, { status: 400 });
    }

    const fullMessage = link ? `${message}\n\n${link}` : message;

    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          'Authorization': 'Basic ' + btoa(`${twilioAccountSid}:${twilioAuthToken}`),
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          To: phone,
          From: twilioPhone,
          Body: fullMessage
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return Response.json({ 
        success: false, 
        error: data.message 
      }, { status: 400 });
    }

    return Response.json({
      success: true,
      message_sid: data.sid
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});