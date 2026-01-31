import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get all data sources
    const [bookingsRes, customersRes, retentionAnalyses] = await Promise.all([
      base44.functions.invoke('squareGetBookings', {}),
      base44.functions.invoke('squareGetCustomers', {}),
      base44.asServiceRole.entities.ClientRetentionAnalysis.list()
    ]);

    const bookings = bookingsRes.data?.bookings || [];
    const customers = customersRes.data?.customers || [];

    // Build client profiles with complete history
    const clientProfiles = customers.map(customer => {
      const customerBookings = bookings.filter(b => b.customer_id === customer.id);
      const completedBookings = customerBookings.filter(b => b.status === 'COMPLETED')
        .sort((a, b) => new Date(a.start_at) - new Date(b.start_at));

      const totalRevenue = completedBookings.reduce((sum, b) => {
        const price = b.appointment_segments?.[0]?.service_variation_version?.price_money?.amount || 0;
        return sum + price;
      }, 0) / 100;

      const firstVisit = completedBookings[0] ? new Date(completedBookings[0].start_at) : null;
      const lastVisit = completedBookings[completedBookings.length - 1] ? 
        new Date(completedBookings[completedBookings.length - 1].start_at) : null;

      return {
        customer_id: customer.id,
        name: `${customer.given_name || ''} ${customer.family_name || ''}`.trim(),
        first_visit_date: firstVisit,
        last_visit_date: lastVisit,
        total_visits: completedBookings.length,
        lifetime_value: totalRevenue,
        acquisition_month: firstVisit ? `${firstVisit.getFullYear()}-${String(firstVisit.getMonth() + 1).padStart(2, '0')}` : null,
        days_since_last_visit: lastVisit ? Math.floor((Date.now() - lastVisit.getTime()) / (1000 * 60 * 60 * 24)) : 999
      };
    }).filter(c => c.first_visit_date);

    // 1. COHORT ANALYSIS
    const cohorts = {};
    clientProfiles.forEach(client => {
      const cohort = client.acquisition_month;
      if (!cohorts[cohort]) {
        cohorts[cohort] = { total: 0, active: 0, churned: 0, retention_rate: 0 };
      }
      cohorts[cohort].total++;
      if (client.days_since_last_visit < 90) {
        cohorts[cohort].active++;
      } else {
        cohorts[cohort].churned++;
      }
    });

    Object.keys(cohorts).forEach(cohort => {
      cohorts[cohort].retention_rate = cohorts[cohort].total > 0 
        ? Math.round((cohorts[cohort].active / cohorts[cohort].total) * 100)
        : 0;
    });

    const cohortData = Object.entries(cohorts)
      .map(([month, data]) => ({ month, ...data }))
      .sort((a, b) => a.month.localeCompare(b.month));

    // 2. LTV TRENDS
    const ltvBuckets = {
      '0-200': { count: 0, avg_visits: 0, total_visits: 0 },
      '200-500': { count: 0, avg_visits: 0, total_visits: 0 },
      '500-1000': { count: 0, avg_visits: 0, total_visits: 0 },
      '1000-2000': { count: 0, avg_visits: 0, total_visits: 0 },
      '2000+': { count: 0, avg_visits: 0, total_visits: 0 }
    };

    clientProfiles.forEach(client => {
      let bucket;
      if (client.lifetime_value < 200) bucket = '0-200';
      else if (client.lifetime_value < 500) bucket = '200-500';
      else if (client.lifetime_value < 1000) bucket = '500-1000';
      else if (client.lifetime_value < 2000) bucket = '1000-2000';
      else bucket = '2000+';

      ltvBuckets[bucket].count++;
      ltvBuckets[bucket].total_visits += client.total_visits;
    });

    Object.keys(ltvBuckets).forEach(bucket => {
      ltvBuckets[bucket].avg_visits = ltvBuckets[bucket].count > 0
        ? Math.round(ltvBuckets[bucket].total_visits / ltvBuckets[bucket].count)
        : 0;
    });

    const ltvData = Object.entries(ltvBuckets).map(([range, data]) => ({
      range,
      count: data.count,
      avg_visits: data.avg_visits
    }));

    // 3. RETENTION STRATEGY SUCCESS RATES
    const strategyPerformance = {};
    retentionAnalyses.forEach(analysis => {
      const strategy = analysis.retention_strategy || 'unknown';
      if (!strategyPerformance[strategy]) {
        strategyPerformance[strategy] = {
          total: 0,
          returned: 0,
          declined: 0,
          pending: 0,
          success_rate: 0,
          avg_days_to_return: 0
        };
      }

      strategyPerformance[strategy].total++;
      
      if (analysis.campaign_result === 'returned') {
        strategyPerformance[strategy].returned++;
      } else if (analysis.campaign_result === 'declined') {
        strategyPerformance[strategy].declined++;
      } else {
        strategyPerformance[strategy].pending++;
      }
    });

    Object.keys(strategyPerformance).forEach(strategy => {
      const data = strategyPerformance[strategy];
      data.success_rate = data.total > 0 
        ? Math.round((data.returned / data.total) * 100)
        : 0;
    });

    const strategyData = Object.entries(strategyPerformance)
      .map(([strategy, data]) => ({ strategy, ...data }))
      .sort((a, b) => b.success_rate - a.success_rate);

    // 4. CLIENT SEGMENTATION
    const segments = {
      vip: { count: 0, total_ltv: 0, avg_ltv: 0, avg_visits: 0, total_visits: 0 },
      high_value: { count: 0, total_ltv: 0, avg_ltv: 0, avg_visits: 0, total_visits: 0 },
      regular: { count: 0, total_ltv: 0, avg_ltv: 0, avg_visits: 0, total_visits: 0 },
      at_risk: { count: 0, total_ltv: 0, avg_ltv: 0, avg_visits: 0, total_visits: 0 }
    };

    clientProfiles.forEach(client => {
      let segment;
      if (client.lifetime_value > 2000) segment = 'vip';
      else if (client.lifetime_value > 800) segment = 'high_value';
      else if (client.days_since_last_visit > 90) segment = 'at_risk';
      else segment = 'regular';

      segments[segment].count++;
      segments[segment].total_ltv += client.lifetime_value;
      segments[segment].total_visits += client.total_visits;
    });

    Object.keys(segments).forEach(segment => {
      segments[segment].avg_ltv = segments[segment].count > 0
        ? Math.round(segments[segment].total_ltv / segments[segment].count)
        : 0;
      segments[segment].avg_visits = segments[segment].count > 0
        ? Math.round(segments[segment].total_visits / segments[segment].count)
        : 0;
    });

    const segmentData = Object.entries(segments).map(([name, data]) => ({
      segment: name,
      count: data.count,
      avg_ltv: data.avg_ltv,
      avg_visits: data.avg_visits
    }));

    // 5. OVERALL METRICS
    const totalClients = clientProfiles.length;
    const activeClients = clientProfiles.filter(c => c.days_since_last_visit < 90).length;
    const avgLTV = totalClients > 0 
      ? Math.round(clientProfiles.reduce((sum, c) => sum + c.lifetime_value, 0) / totalClients)
      : 0;
    const overallRetentionRate = totalClients > 0 
      ? Math.round((activeClients / totalClients) * 100)
      : 0;

    return Response.json({
      cohorts: cohortData,
      ltv_distribution: ltvData,
      strategy_performance: strategyData,
      segments: segmentData,
      summary: {
        total_clients: totalClients,
        active_clients: activeClients,
        retention_rate: overallRetentionRate,
        avg_ltv: avgLTV,
        total_campaigns: retentionAnalyses.length,
        successful_campaigns: retentionAnalyses.filter(a => a.campaign_result === 'returned').length
      }
    });

  } catch (error) {
    console.error('Retention metrics error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});