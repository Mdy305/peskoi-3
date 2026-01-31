import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const { widget_client_id, session_id, message, customer_info } = await req.json();

    if (!widget_client_id || !session_id) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const base44 = createClientFromRequest(req);

    // Get SaaS client
    const clients = await base44.asServiceRole.entities.SaasClient.filter({ widget_client_id });
    if (!clients || clients.length === 0) {
      return Response.json({ error: 'Invalid client ID' }, { status: 404 });
    }

    const saasClient = clients[0];

    if (!saasClient.widget_enabled) {
      return Response.json({ error: 'Widget disabled' }, { status: 403 });
    }

    // Get or create conversation
    let conversations = await base44.asServiceRole.entities.WidgetConversation.filter({
      session_id
    });

    let conversation;
    if (conversations.length === 0) {
      conversation = await base44.asServiceRole.entities.WidgetConversation.create({
        saas_client_id: saasClient.id,
        widget_client_id,
        session_id,
        customer_name: customer_info?.name,
        customer_email: customer_info?.email,
        customer_phone: customer_info?.phone,
        messages: []
      });
    } else {
      conversation = conversations[0];
    }

    // Add user message
    const updatedMessages = [
      ...(conversation.messages || []),
      {
        role: 'user',
        content: message,
        timestamp: new Date().toISOString()
      }
    ];

    // Get Square catalog for context and upsells - REQUIRED
    let servicesContext = '';
    let catalogItems = [];
    
    if (!saasClient.square_access_token) {
      return Response.json({ 
        error: 'Square not connected',
        message: 'Please connect Square to continue'
      }, { status: 403 });
    }

    let accessToken = saasClient.square_access_token;
    let servicesRes = await fetch('https://connect.squareup.com/v2/catalog/list?types=ITEM', {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Square-Version': '2024-10-17'
      }
    });

    // Auto-refresh token if expired
    if (servicesRes.status === 401) {
      const refreshRes = await base44.asServiceRole.functions.invoke('squareRefreshToken', {
        saas_client_id: saasClient.id
      });
      
      if (refreshRes.data?.success) {
        accessToken = refreshRes.data.access_token;
        servicesRes = await fetch('https://connect.squareup.com/v2/catalog/list?types=ITEM', {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Square-Version': '2024-10-17'
          }
        });
      }
    }

    if (servicesRes.ok) {
      const servicesData = await servicesRes.json();
      if (servicesData.objects) {
        catalogItems = servicesData.objects.map(obj => ({
          id: obj.id,
          name: obj.item_data?.name,
          price: (obj.item_data?.variations?.[0]?.item_variation_data?.price_money?.amount || 0) / 100,
          category: obj.item_data?.category?.name || 'Service'
        }));
        servicesContext = catalogItems.map(item => 
          `${item.name} ($${item.price})`
        ).join(', ');
      }
    }

    if (!servicesContext) {
      return Response.json({ 
        error: 'No services configured',
        message: 'Please configure services in Square'
      }, { status: 503 });
    }

    // Analyze conversation for upsell opportunities
    const conversationText = updatedMessages.map(m => m.content).join(' ').toLowerCase();
    let upsellContext = '';
    
    if (catalogItems.length > 0) {
      // Detect mentioned services
      const mentionedServices = catalogItems.filter(item => 
        conversationText.includes(item.name.toLowerCase())
      );
      
      // Intelligent upsell logic
      if (mentionedServices.length > 0) {
        const relatedItems = catalogItems.filter(item => 
          !mentionedServices.some(m => m.id === item.id) &&
          (item.price > mentionedServices[0].price * 0.5 && item.price < mentionedServices[0].price * 2)
        );
        
        if (relatedItems.length > 0) {
          upsellContext = `\n\nUpsell Opportunity: Customer mentioned ${mentionedServices[0].name}. Consider naturally mentioning: ${relatedItems.slice(0, 2).map(i => i.name).join(' or ')} as complementary options if contextually appropriate. Be subtle.`;
        }
      }
    }

    // Generate AI response with booking and upsell intelligence
    const aiPrompt = `You are the AI concierge for ${saasClient.business_name}.

Available Services: ${servicesContext}

Customer Message: "${message}"

Previous Conversation:
${updatedMessages.slice(-6, -1).map(m => `${m.role}: ${m.content}`).join('\n')}
${upsellContext}

Rules:
- Be warm, luxury-focused, and concise
- If customer asks about booking or shows interest, offer to schedule directly: respond with JSON in this format: {"type":"booking_flow","message":"your message"}
- Suggest complementary services naturally when relevant
- Never be pushy with upsells
- If booking intent detected, initiate booking flow

Respond naturally:`;

    const aiResponse = await base44.integrations.Core.InvokeLLM({
      prompt: aiPrompt
    });
    
    // Check if AI wants to start booking flow
    let bookingFlow = null;
    let finalResponse = aiResponse;
    
    try {
      const parsed = JSON.parse(aiResponse);
      if (parsed.type === 'booking_flow') {
        bookingFlow = {
          step: 'select_service',
          services: catalogItems.slice(0, 5)
        };
        finalResponse = parsed.message;
      }
    } catch (e) {
      // Not JSON, regular response
    }

    // Add AI message
    updatedMessages.push({
      role: 'assistant',
      content: aiResponse,
      timestamp: new Date().toISOString()
    });

    // Detect intent
    const intentDetection = message.toLowerCase();
    let intent = 'inquiry';
    if (intentDetection.includes('book') || intentDetection.includes('appointment') || intentDetection.includes('schedule')) {
      intent = 'booking';
    } else if (intentDetection.includes('help') || intentDetection.includes('question') || intentDetection.includes('support')) {
      intent = 'support';
    }

    // Update conversation
    await base44.asServiceRole.entities.WidgetConversation.update(conversation.id, {
      messages: updatedMessages,
      intent,
      customer_name: customer_info?.name || conversation.customer_name,
      customer_email: customer_info?.email || conversation.customer_email,
      customer_phone: customer_info?.phone || conversation.customer_phone
    });

    // Update client stats
    await base44.asServiceRole.entities.SaasClient.update(saasClient.id, {
      total_conversations: (saasClient.total_conversations || 0) + 1
    });

    return Response.json({
      success: true,
      message: finalResponse,
      intent,
      booking_flow: bookingFlow,
      upsell_suggestions: catalogItems.length > 0 ? catalogItems.slice(0, 3).map(i => ({
        name: i.name,
        price: i.price
      })) : null
    });

  } catch (error) {
    console.error('Widget chat error:', error);
    return Response.json(
      { error: error.message || 'Failed to process message' },
      { status: 500 }
    );
  }
});