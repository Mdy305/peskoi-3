import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const { phone_number, name, email } = await req.json();

    if (!phone_number || !name) {
      return Response.json({ error: 'phone_number and name required' }, { status: 400 });
    }

    // Get Square connection
    const connectionRes = await base44.functions.invoke('squareGetConnection', {});
    const connection = connectionRes.data;

    if (!connection || connection.status !== 'active') {
      return Response.json({ error: 'Square not connected' }, { status: 400 });
    }

    const nameParts = name.trim().split(' ');
    const given_name = nameParts[0];
    const family_name = nameParts.slice(1).join(' ') || '';

    // Create in Square
    const response = await fetch('https://connect.squareup.com/v2/customers', {
      method: 'POST',
      headers: {
        'Square-Version': '2024-01-18',
        'Authorization': `Bearer ${connection.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        given_name,
        family_name,
        phone_number,
        email_address: email || undefined
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return Response.json({ error: data.errors?.[0]?.detail || 'Failed to create customer' }, { status: 400 });
    }

    return Response.json({
      success: true,
      client: {
        id: data.customer.id,
        name: `${data.customer.given_name} ${data.customer.family_name}`.trim(),
        phone: data.customer.phone_number,
        email: data.customer.email_address
      }
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});