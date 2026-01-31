import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get completed appointments from last 7 days
    const appointments = await base44.asServiceRole.entities.Appointment.list('-created_date');
    const recentCompleted = appointments.filter(apt => {
      const daysSince = Math.floor((new Date() - new Date(apt.created_date)) / (1000 * 60 * 60 * 24));
      return apt.status === 'completed' && daysSince <= 7;
    });

    const results = [];

    for (const apt of recentCompleted) {
      // Check if product recommendation already sent
      const existingRecs = await base44.asServiceRole.entities.ProductRecommendation.filter({
        appointment_id: apt.id
      });

      if (existingRecs.length > 0) {
        continue; // Already processed
      }

      // Check client's response history to avoid over-messaging
      const clientHistory = await base44.asServiceRole.entities.ProductRecommendation.filter({
        client_phone: apt.client_phone
      });

      const ignored = clientHistory.filter(r => r.status === 'ignored').length;
      if (ignored >= 3) {
        continue; // Client has ignored 3+ recommendations, stop sending
      }

      // Get service suggestions for next booking
      let serviceSuggestions = [];
      try {
        const suggestResponse = await base44.functions.invoke('suggestServicesForClient', {
          client_phone: apt.client_phone,
          client_email: apt.client_email
        });
        serviceSuggestions = suggestResponse.data?.suggestions || [];
      } catch (e) {
        console.error('Failed to get service suggestions:', e);
      }

      // Determine if product recommendation or rebooking makes sense
      const shouldRecommendProduct = apt.services?.some(s => 
        s.toLowerCase().includes('color') || 
        s.toLowerCase().includes('treatment') ||
        s.toLowerCase().includes('keratin')
      );

      const shouldSuggestRebook = serviceSuggestions.some(s => s.urgency === 'due_soon' || s.urgency === 'overdue');

      if (shouldRecommendProduct) {
        // Trigger product recommendation
        await base44.asServiceRole.entities.ProductRecommendation.create({
          appointment_id: apt.id,
          client_name: apt.client_name,
          client_phone: apt.client_phone,
          client_email: apt.client_email,
          service_completed: apt.services?.join(', '),
          products_recommended: [],
          channel: 'sms',
          status: 'pending'
        });

        results.push({
          client: apt.client_name,
          action: 'product_recommendation',
          reason: 'Service requires product aftercare'
        });
      }

      if (shouldSuggestRebook) {
        // Get optimal timing
        const timingResponse = await base44.functions.invoke('analyzeOptimalTiming', {
          client_phone: apt.client_phone,
          client_email: apt.client_email
        });

        const optimalTime = timingResponse.data?.optimal_send_time || '10:00';
        const [hour, minute] = optimalTime.split(':');
        
        const sendDate = new Date();
        sendDate.setHours(parseInt(hour), parseInt(minute), 0, 0);

        // Create outreach attempt
        await base44.asServiceRole.entities.OutreachAttempt.create({
          client_name: apt.client_name,
          client_phone: apt.client_phone,
          client_email: apt.client_email,
          trigger_reason: 'repeatable_service',
          channel: 'sms',
          message_sent: '',
          suggested_service: serviceSuggestions[0]?.service || apt.services?.[0],
          days_since_last_visit: serviceSuggestions[0]?.estimated_days || 0,
          last_service: apt.services?.[0],
          response_status: 'pending'
        });

        results.push({
          client: apt.client_name,
          action: 'rebooking_suggestion',
          service: serviceSuggestions[0]?.service,
          timing: optimalTime
        });
      }
    }

    return Response.json({
      success: true,
      processed: recentCompleted.length,
      actions_taken: results.length,
      details: results
    });

  } catch (error) {
    console.error('Auto schedule follow-ups error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});