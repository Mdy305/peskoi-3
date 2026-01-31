import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    // Get business info for geo context
    const businesses = await base44.asServiceRole.entities.Business.list();
    const business = businesses[0] || {};

    // Get conversation insights
    const insights = await base44.asServiceRole.entities.ConversationInsight.list('-created_date', 100);

    // Extract high-converting services
    const serviceStats = {};
    insights.forEach(i => {
      i.services_mentioned?.forEach(service => {
        if (!serviceStats[service]) {
          serviceStats[service] = { mentions: 0, bookings: 0 };
        }
        serviceStats[service].mentions++;
        if (i.outcome === "booked") {
          serviceStats[service].bookings++;
        }
      });
    });

    const highConvertingServices = Object.entries(serviceStats)
      .map(([service, stats]) => ({
        service,
        conversionRate: stats.mentions > 0 ? (stats.bookings / stats.mentions) : 0
      }))
      .filter(s => s.conversionRate >= 0.4)
      .sort((a, b) => b.conversionRate - a.conversionRate)
      .map(s => s.service);

    // Extract frequently asked questions
    const questionCounts = {};
    insights.forEach(i => {
      if (i.question) {
        questionCounts[i.question] = (questionCounts[i.question] || 0) + 1;
      }
    });
    const topQuestions = Object.entries(questionCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([q]) => q);

    // Extract location keywords
    const locationKeywords = new Set();
    insights.forEach(i => {
      i.location_keywords?.forEach(loc => locationKeywords.add(loc));
    });

    // Build geo-optimized context
    const geoContext = {
      business_name: business.business_name || "our salon",
      address: business.address || "",
      location_keywords: Array.from(locationKeywords),
      high_converting_services: highConvertingServices,
      common_questions: topQuestions,
      total_bookings: insights.filter(i => i.outcome === "booked").length,
      conversion_rate: insights.length > 0 
        ? Math.round((insights.filter(i => i.outcome === "booked").length / insights.length) * 100)
        : 0
    };

    return Response.json(geoContext);

  } catch (error) {
    console.error('Get geo context error:', error);
    return Response.json(
      { error: error.message || 'Failed to get geo context' },
      { status: 500 }
    );
  }
});