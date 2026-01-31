import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    // Get all pending retention analyses
    const analyses = await base44.asServiceRole.entities.ClientRetentionAnalysis.filter({
      campaign_triggered: true,
      campaign_result: 'pending'
    });

    if (analyses.length === 0) {
      return Response.json({ tracked: 0 });
    }

    // Get recent bookings to check if clients returned
    const bookingsRes = await base44.functions.invoke('squareGetBookings', {});
    const bookings = bookingsRes.data?.bookings || [];

    let tracked = 0;

    for (const analysis of analyses) {
      // Check if campaign was sent more than 7 days ago
      const campaignDate = new Date(analysis.updated_date);
      const daysSinceCampaign = Math.floor((Date.now() - campaignDate.getTime()) / (1000 * 60 * 60 * 24));

      if (daysSinceCampaign < 7) continue; // Wait at least 7 days

      // Check if client booked after campaign
      const clientBookings = bookings.filter(b => {
        const customerNote = b.customer_note || '';
        return customerNote.toLowerCase().includes(analysis.client_name.toLowerCase()) ||
               (analysis.client_phone && customerNote.includes(analysis.client_phone));
      });

      const hasReturned = clientBookings.some(b => 
        new Date(b.created_at) > campaignDate
      );

      // Update result
      let result = 'no_response';
      if (hasReturned) {
        result = 'returned';
      } else if (daysSinceCampaign > 30) {
        result = 'declined';
      }

      await base44.asServiceRole.entities.ClientRetentionAnalysis.update(analysis.id, {
        campaign_result: result
      });

      tracked++;
    }

    return Response.json({
      tracked,
      total: analyses.length
    });

  } catch (error) {
    console.error('Tracking error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});