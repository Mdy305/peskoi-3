import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { booking_id } = await req.json();

    if (!booking_id) {
      return Response.json({ error: 'booking_id required' }, { status: 400 });
    }

    // Get Square connection
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({ error: 'No active Square connection' }, { status: 400 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com'
      : 'https://connect.squareup.com';

    // Get booking details
    const bookingResponse = await fetch(
      `${baseUrl}/v2/bookings/${booking_id}`,
      {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json',
          'Square-Version': '2024-10-17'
        }
      }
    );

    if (!bookingResponse.ok) {
      return Response.json({ error: 'Failed to fetch booking' }, { status: 400 });
    }

    const { booking } = await bookingResponse.json();
    const customerId = booking.customer_id;
    const serviceVariationId = booking.appointment_segments?.[0]?.service_variation_id;

    if (!customerId) {
      return Response.json({ error: 'No customer associated with booking' }, { status: 400 });
    }

    // Get customer details
    const customerResponse = await fetch(
      `${baseUrl}/v2/customers/${customerId}`,
      {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Square-Version': '2024-10-17'
        }
      }
    );

    const { customer } = await customerResponse.json();

    // Get customer's booking history
    const historyResponse = await fetch(
      `${baseUrl}/v2/bookings?customer_id=${customerId}&limit=20`,
      {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Square-Version': '2024-10-17'
        }
      }
    );

    const { bookings: customerHistory = [] } = await historyResponse.json();

    // Check previous product recommendations
    const previousRecommendations = await base44.asServiceRole.entities.ProductRecommendation.filter({
      client_phone: customer.phone_number || customer.email_address,
      created_by: user.email
    });

    // Get last recommended products
    const lastRecommended = previousRecommendations
      .sort((a, b) => new Date(b.created_date) - new Date(a.created_date))
      .slice(0, 3)
      .flatMap(r => r.products_recommended?.map(p => p.name) || []);

    // Get brand DNA
    const businesses = await base44.asServiceRole.entities.Business.filter({
      created_by: user.email
    });

    const brandDNA = businesses[0]?.brand_dna || {};

    // Get catalog to identify service
    const catalogResponse = await fetch(
      `${baseUrl}/v2/catalog/object/${serviceVariationId}`,
      {
        headers: {
          'Authorization': `Bearer ${connection.access_token}`,
          'Square-Version': '2024-10-17'
        }
      }
    );

    const { object: serviceObject } = await catalogResponse.json();
    const serviceName = serviceObject?.item_variation_data?.name || 'service';

    // Generate AI recommendation
    const recommendation = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `You are a senior stylist at a ${brandDNA.tone || 'luxury'} salon making a subtle product recommendation.

Service just completed: ${serviceName}
Customer visit history: ${customerHistory.length} visits
Brand voice: ${brandDNA.voice_style || 'calm confident'}
Brand positioning: ${brandDNA.service_positioning || 'premium quality'}

Products to AVOID (already recommended): ${lastRecommended.join(', ') || 'none'}

Based on this service, suggest ONE product that would genuinely benefit this client.

Rules:
- Maximum ONE product
- Must be relevant to the service completed
- Never repeat recently recommended products
- Sound like a professional suggestion, not a sales pitch
- Keep it brief and natural
- If no relevant product exists, return null

Return JSON format:
{
  "product_name": "Product name" or null,
  "reason": "Why this product benefits them" or null,
  "suggested_message": "Natural message to send client" or null
}`,
      response_json_schema: {
        type: "object",
        properties: {
          product_name: { type: ["string", "null"] },
          reason: { type: ["string", "null"] },
          suggested_message: { type: ["string", "null"] }
        }
      }
    });

    // If no recommendation, exit gracefully
    if (!recommendation.product_name) {
      return Response.json({ 
        success: true,
        recommendation: null,
        reason: 'No relevant product for this visit'
      });
    }

    // Store recommendation
    const record = await base44.asServiceRole.entities.ProductRecommendation.create({
      appointment_id: booking_id,
      client_name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim(),
      client_phone: customer.phone_number,
      client_email: customer.email_address,
      service_completed: serviceName,
      products_recommended: [{
        name: recommendation.product_name,
        reason: recommendation.reason,
        priority: 'primary'
      }],
      message_sent: recommendation.suggested_message,
      channel: customer.phone_number ? 'sms' : 'email',
      status: 'pending',
      created_by: user.email
    });

    return Response.json({
      success: true,
      recommendation: {
        product: recommendation.product_name,
        message: recommendation.suggested_message,
        record_id: record.id
      }
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});