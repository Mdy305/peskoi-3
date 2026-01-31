import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get business and appointments
    const businesses = await base44.entities.Business.list();
    if (!businesses || businesses.length === 0) {
      return Response.json({ coaching: [] });
    }

    const business = businesses[0];
    const appointments = await base44.entities.Appointment.list('-appointment_date', 500);

    // Analyze data and generate coaching insights
    const coaching = [];

    // Service performance analysis
    const serviceInsights = analyzeServicePerformance(appointments);
    if (serviceInsights) coaching.push(serviceInsights);

    // Revenue optimization
    const revenueInsights = analyzeRevenue(appointments);
    if (revenueInsights) coaching.push(revenueInsights);

    // Booking patterns
    const bookingInsights = analyzeBookingPatterns(appointments);
    if (bookingInsights) coaching.push(bookingInsights);

    // Client retention
    const retentionInsights = analyzeRetention(appointments);
    if (retentionInsights) coaching.push(retentionInsights);

    // Staffing recommendations
    const staffingInsights = analyzeStaffing(appointments);
    if (staffingInsights) coaching.push(staffingInsights);

    return Response.json({
      coaching: coaching.slice(0, 5), // Top 5 insights
      business_health: calculateHealthScore(appointments)
    });

  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});

function analyzeServicePerformance(appointments) {
  const serviceStats = {};
  let totalRevenue = 0;

  appointments.forEach(apt => {
    if (apt.status !== 'completed' || !apt.services) return;

    apt.services.forEach(service => {
      if (!serviceStats[service]) {
        serviceStats[service] = { count: 0, revenue: 0 };
      }
      serviceStats[service].count++;
      if (apt.price_estimate) {
        serviceStats[service].revenue += apt.price_estimate / apt.services.length;
        totalRevenue += apt.price_estimate / apt.services.length;
      }
    });
  });

  const services = Object.entries(serviceStats)
    .map(([name, stats]) => ({ name, ...stats }))
    .sort((a, b) => b.revenue - a.revenue);

  if (services.length === 0) return null;

  // Find underperforming services
  const avgRevenue = totalRevenue / services.length;
  const underperforming = services.filter(s => s.revenue < avgRevenue * 0.5);

  if (underperforming.length > 0) {
    return {
      category: 'Service Mix',
      priority: 'high',
      insight: `${underperforming[0].name} is underperforming`,
      action: `Promote ${underperforming[0].name} with a limited-time offer or package it with popular services`,
      data: `Only ${underperforming[0].count} bookings vs ${services[0].count} for ${services[0].name}`,
      implementation: [
        'Create a package deal',
        'Train staff on upselling',
        'Add to confirmation messages'
      ]
    };
  }

  // Recommend doubling down on top service
  return {
    category: 'Service Mix',
    priority: 'medium',
    insight: `${services[0].name} is your top revenue driver`,
    action: `Increase capacity for ${services[0].name} by 20% - it generates ${Math.round((services[0].revenue / totalRevenue) * 100)}% of revenue`,
    data: `${services[0].count} bookings, $${Math.round(services[0].revenue)} revenue`,
    implementation: [
      'Add more time slots',
      'Cross-train another stylist',
      'Feature prominently on website'
    ]
  };
}

function analyzeRevenue(appointments) {
  const completedApts = appointments.filter(a => a.status === 'completed' && a.price_estimate);
  
  if (completedApts.length < 10) return null;

  const totalRevenue = completedApts.reduce((sum, a) => sum + (a.price_estimate || 0), 0);
  const avgTicket = totalRevenue / completedApts.length;

  // Find high-value vs low-value appointments
  const highValue = completedApts.filter(a => a.price_estimate > avgTicket * 1.5);
  const lowValue = completedApts.filter(a => a.price_estimate < avgTicket * 0.7);

  if (lowValue.length > highValue.length) {
    return {
      category: 'Revenue',
      priority: 'high',
      insight: 'Average ticket size can increase 30%',
      action: `Focus on service bundling - ${Math.round((lowValue.length / completedApts.length) * 100)}% of appointments are single-service`,
      data: `Current avg: $${Math.round(avgTicket)}. Target: $${Math.round(avgTicket * 1.3)}`,
      implementation: [
        'Create 3 signature packages',
        'Train on consultative selling',
        'Offer add-ons at checkout'
      ]
    };
  }

  return null;
}

function analyzeBookingPatterns(appointments) {
  const byDay = {};
  const byHour = {};

  appointments.forEach(apt => {
    if (!apt.appointment_date || !apt.appointment_time) return;

    const date = new Date(apt.appointment_date);
    const day = date.toLocaleDateString('en-US', { weekday: 'long' });
    
    byDay[day] = (byDay[day] || 0) + 1;

    const hour = parseInt(apt.appointment_time.split(':')[0]);
    byHour[hour] = (byHour[hour] || 0) + 1;
  });

  const days = Object.entries(byDay).sort((a, b) => a[1] - b[1]);
  const hours = Object.entries(byHour).sort((a, b) => a[1] - b[1]);

  if (days.length > 0 && days[0][1] < days[days.length - 1][1] * 0.5) {
    return {
      category: 'Scheduling',
      priority: 'medium',
      insight: `${days[0][0]}s are 50% slower than peak days`,
      action: `Run a "${days[0][0]} Special" to fill gaps - offer 15% off for new clients`,
      data: `${days[0][0]}: ${days[0][1]} bookings vs ${days[days.length - 1][0]}: ${days[days.length - 1][1]}`,
      implementation: [
        'Promote on social media',
        'Text existing clients',
        'Adjust staff schedule'
      ]
    };
  }

  return null;
}

function analyzeRetention(appointments) {
  const clientVisits = {};

  appointments.forEach(apt => {
    if (apt.status !== 'completed') return;
    clientVisits[apt.client_name] = (clientVisits[apt.client_name] || 0) + 1;
  });

  const oneTime = Object.values(clientVisits).filter(v => v === 1).length;
  const repeat = Object.values(clientVisits).filter(v => v > 1).length;
  const loyal = Object.values(clientVisits).filter(v => v >= 5).length;

  const total = Object.keys(clientVisits).length;
  if (total < 10) return null;

  const retentionRate = (repeat / total) * 100;

  if (retentionRate < 50) {
    return {
      category: 'Retention',
      priority: 'critical',
      insight: `${Math.round(retentionRate)}% retention rate is below industry standard (60-70%)`,
      action: 'Implement automatic rebooking at checkout and 3-day follow-up texts',
      data: `${oneTime} one-time clients vs ${repeat} returning`,
      implementation: [
        'Pre-book next appointment before leaving',
        'Send thank-you text day 3',
        'Reminder text week 4',
        'Special offer week 6'
      ]
    };
  }

  if (loyal > 0) {
    return {
      category: 'Retention',
      priority: 'medium',
      insight: `You have ${loyal} VIP clients (5+ visits)`,
      action: 'Create a loyalty program with exclusive perks to increase lifetime value',
      data: `${Math.round((loyal / total) * 100)}% of clients are loyal`,
      implementation: [
        'VIP priority booking',
        'Birthday month discount',
        'Referral rewards'
      ]
    };
  }

  return null;
}

function analyzeStaffing(appointments) {
  const byStylist = {};
  const byDate = {};

  appointments.forEach(apt => {
    if (!apt.stylist) return;
    
    byStylist[apt.stylist] = (byStylist[apt.stylist] || 0) + 1;

    const date = apt.appointment_date;
    if (!byDate[date]) byDate[date] = 0;
    byDate[date]++;
  });

  const stylists = Object.entries(byStylist).sort((a, b) => b[1] - a[1]);
  const dates = Object.entries(byDate).sort((a, b) => b[1] - a[1]);

  if (stylists.length > 1) {
    const topStylist = stylists[0];
    const avgBookings = stylists.reduce((sum, s) => sum + s[1], 0) / stylists.length;

    if (topStylist[1] > avgBookings * 2) {
      return {
        category: 'Staffing',
        priority: 'high',
        insight: `${topStylist[0]} is at capacity with ${topStylist[1]} bookings`,
        action: 'Hire or cross-train to handle overflow - you're likely losing bookings',
        data: `${topStylist[0]}: ${topStylist[1]} vs team avg: ${Math.round(avgBookings)}`,
        implementation: [
          'Post job listing',
          'Train assistant on basics',
          'Consider wait list system'
        ]
      };
    }
  }

  return null;
}

function calculateHealthScore(appointments) {
  let score = 70; // baseline

  const completed = appointments.filter(a => a.status === 'completed');
  const cancelled = appointments.filter(a => a.status === 'cancelled');
  const noShow = appointments.filter(a => a.status === 'no-show');

  // Completion rate
  const completionRate = completed.length / appointments.length;
  if (completionRate > 0.9) score += 10;
  else if (completionRate < 0.7) score -= 10;

  // Cancellation rate
  const cancelRate = (cancelled.length + noShow.length) / appointments.length;
  if (cancelRate < 0.1) score += 10;
  else if (cancelRate > 0.2) score -= 10;

  // Growth (last 30 days vs previous 30)
  const today = new Date();
  const thirtyDaysAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sixtyDaysAgo = new Date(today.getTime() - 60 * 24 * 60 * 60 * 1000);

  const recent = appointments.filter(a => new Date(a.appointment_date) >= thirtyDaysAgo).length;
  const previous = appointments.filter(a => {
    const d = new Date(a.appointment_date);
    return d >= sixtyDaysAgo && d < thirtyDaysAgo;
  }).length;

  if (recent > previous * 1.1) score += 10;
  else if (recent < previous * 0.9) score -= 10;

  return Math.max(0, Math.min(100, score));
}