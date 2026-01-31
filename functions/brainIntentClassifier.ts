import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user || !user.square_merchant_id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { text, customer_phone, customer_id, channel = 'voice' } = await req.json();

    // Fetch Square context
    const [connection, services, customers, bookings] = await Promise.all([
      base44.entities.SquareConnection.filter({ merchant_id: user.square_merchant_id, status: 'active' }),
      base44.functions.invoke('squareGetServices', {}),
      base44.functions.invoke('squareGetCustomers', {}),
      base44.functions.invoke('squareGetBookings', {})
    ]);

    if (connection.length === 0) {
      return Response.json({ 
        intent: 'error',
        message: 'Square connection required',
        requiresApproval: false 
      });
    }

    // Get customer profile if available
    let customerContext = {};
    if (customer_id || customer_phone) {
      const profiles = await base44.entities.CustomerProfile.filter({
        merchant_id: user.square_merchant_id,
        square_customer_id: customer_id
      });
      customerContext = profiles[0] || {};
    }

    // LLM-based intent classification
    const classification = await base44.integrations.Core.InvokeLLM({
      prompt: `You are PESKOI Brain, a luxury salon AI concierge. Classify this customer request.

Customer Request: "${text}"

Customer Context:
${JSON.stringify(customerContext, null, 2)}

Available Services:
${JSON.stringify(services.data?.services?.slice(0, 10) || [], null, 2)}

Upcoming Bookings Today:
${JSON.stringify(bookings.data?.bookings?.slice(0, 5) || [], null, 2)}

Classify intent and extract parameters. Available intents:
- book_appointment: Customer wants to book/schedule
- check_availability: Asking about open times
- modify_booking: Change/cancel existing appointment
- business_info: Hours, location, services, pricing
- customer_info: Update profile, preferences
- emergency: Urgent issue requiring immediate attention
- unknown: Cannot classify

Output structured response.`,
      response_json_schema: {
        type: 'object',
        properties: {
          intent: { type: 'string' },
          confidence: { type: 'number' },
          extracted_params: {
            type: 'object',
            properties: {
              service_name: { type: 'string' },
              preferred_date: { type: 'string' },
              preferred_time: { type: 'string' },
              team_member_name: { type: 'string' },
              customer_name: { type: 'string' }
            }
          },
          reasoning: { type: 'string' },
          requires_live_availability: { type: 'boolean' },
          suggested_response: { type: 'string' }
        }
      }
    });

    return Response.json({
      ...classification,
      customer_context: customerContext,
      square_context: {
        services: services.data?.services?.length || 0,
        upcoming_bookings: bookings.data?.bookings?.length || 0
      }
    });

  } catch (error) {
    console.error('Intent classification error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});