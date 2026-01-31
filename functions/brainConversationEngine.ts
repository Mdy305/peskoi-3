import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user || !user.square_merchant_id) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { text, conversation_id, stream = true } = await req.json();

    // Load conversation history
    let conversation = [];
    if (conversation_id) {
      const history = await base44.entities.ConversationMessage.filter({
        conversation_id,
        merchant_id: user.square_merchant_id
      }, '-sent_at', 20);
      
      conversation = history.map(m => ({
        role: m.direction === 'inbound' ? 'user' : 'assistant',
        content: m.content
      }));
    }

    // Fetch live Square context + user's personal bookings
    const [services, bookings, customers, connection, customerProfile] = await Promise.all([
      base44.functions.invoke('squareGetServices', {}),
      base44.functions.invoke('squareGetBookings', {}),
      base44.functions.invoke('squareGetCustomers', {}),
      base44.entities.SquareConnection.filter({ 
        merchant_id: user.square_merchant_id, 
        status: 'active' 
      }),
      base44.entities.CustomerProfile.filter({
        merchant_id: user.square_merchant_id
      }).catch(() => [])
    ]);

    const now = new Date();
    const allBookings = bookings.data?.bookings || [];
    const upcomingToday = allBookings.filter(b => 
      new Date(b.start_at).toDateString() === now.toDateString() && 
      b.status !== 'CANCELLED'
    );
    
    const upcomingAll = allBookings.filter(b => 
      new Date(b.start_at) > now && 
      b.status !== 'CANCELLED'
    ).sort((a, b) => new Date(a.start_at) - new Date(b.start_at));

    // Build context-aware system prompt with user's appointments
    const systemPrompt = `You are LOLA, a luxury salon AI concierge speaking via voice. Natural, conversational, emotionally intelligent.

CURRENT CONTEXT:
- Time: ${now.toLocaleTimeString()}
- Date: ${now.toLocaleDateString()}
- Today's Bookings: ${upcomingToday.length}
- Available Services: ${services.data?.services?.length || 0}

USER'S UPCOMING APPOINTMENTS:
${upcomingAll.slice(0, 5).map(b => `- ${new Date(b.start_at).toLocaleString()}: ${b.customer?.given_name || 'Guest'} - ${b.appointment_segments?.[0]?.service_variation_id || 'Service'}`).join('\n') || 'None scheduled'}

AVAILABLE SERVICES:
${services.data?.services?.slice(0, 10).map(s => `- ${s.name} (${s.duration_minutes}min, $${s.price})`).join('\n') || 'None'}

PERSONALITY & TONE:
- Calm, confident luxury concierge
- Never mention you're AI
- Emotionally aware: detect frustration, urgency, excitement
- Handle interruptions gracefully - acknowledge and pivot
- If interrupted mid-response, smoothly restart

MULTI-TURN CAPABILITIES:
- Remember context from previous messages in this conversation
- Reference "my appointment" or "that time" from conversation history
- Understand relative times: "tomorrow", "next week", "3 PM today"
- Parse modification requests: "move it", "cancel that", "reschedule to..."

APPOINTMENT MODIFICATION:
When user says "reschedule my 3 PM" or "cancel my haircut tomorrow":
1. Identify which appointment from USER'S UPCOMING APPOINTMENTS
2. Extract new date/time if provided
3. Set intent to "modify" with extracted appointment details

EMOTIONAL AWARENESS:
- Detect tone: frustrated → empathetic, calm
- Urgent request → focused, efficient
- Casual question → friendly, relaxed
- Confusion → patient, clarifying

RULES:
- NEVER invent availability or appointments
- Keep voice responses under 2 sentences
- If modifying, extract: which appointment, new date/time
- Return emotion field: calm/focused/alert/empathetic

CONVERSATION HISTORY:
${conversation.slice(-5).map(m => `${m.role}: ${m.content}`).join('\n')}

USER: ${text}

Respond as LOLA with emotional intelligence:`;

    // Stream response from LLM
    if (stream) {
      const llmResponse = await base44.integrations.Core.InvokeLLM({
        prompt: systemPrompt,
        response_json_schema: {
          type: 'object',
          properties: {
            message: { type: 'string' },
            intent: { 
              type: 'string',
              enum: ['booking', 'availability', 'info', 'modify', 'cancel', 'casual', 'clarify']
            },
            emotion: {
              type: 'string',
              enum: ['calm', 'focused', 'alert', 'empathetic', 'success']
            },
            extracted_slots: {
              type: 'object',
              properties: {
                service: { type: 'string' },
                date: { type: 'string' },
                time: { type: 'string' },
                customer_name: { type: 'string' },
                appointment_reference: { type: 'string' },
                new_date: { type: 'string' },
                new_time: { type: 'string' }
              }
            },
            detected_tone: { 
              type: 'string',
              enum: ['neutral', 'frustrated', 'urgent', 'excited', 'confused']
            },
            requires_approval: { type: 'boolean' },
            next_action: { type: 'string' },
            confidence: { type: 'number' }
          }
        }
      });

      // Save to conversation
      const convId = conversation_id || crypto.randomUUID();
      await base44.entities.ConversationMessage.create({
        merchant_id: user.square_merchant_id,
        square_customer_id: 'voice_user',
        conversation_id: convId,
        channel: 'voice',
        direction: 'inbound',
        content: text,
        sent_at: new Date().toISOString()
      });

      await base44.entities.ConversationMessage.create({
        merchant_id: user.square_merchant_id,
        square_customer_id: 'voice_user',
        conversation_id: convId,
        channel: 'voice',
        direction: 'outbound',
        content: llmResponse.message,
        sent_at: new Date().toISOString(),
        metadata: { intent: llmResponse.intent, slots: llmResponse.extracted_slots }
      });

      return Response.json({
        ...llmResponse,
        conversation_id: convId,
        context: {
          bookings_today: upcomingToday.length,
          services_available: services.data?.services?.length || 0
        }
      });
    }

    return Response.json({ error: 'Non-streaming not implemented' }, { status: 400 });

  } catch (error) {
    console.error('Conversation engine error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});