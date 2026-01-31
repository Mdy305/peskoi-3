import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { scenario = 'realistic' } = await req.json().catch(() => ({}));

    // Market assumptions
    const squareMarketplace = {
      total_sellers: 2000000, // Square has ~2M active sellers
      appointment_businesses: 400000, // ~20% use appointments (salons, spas, etc.)
      marketplace_reach: 0.05 // 5% will see PESKOI in marketplace
    };

    // Conversion rate assumptions by scenario
    const scenarios = {
      conservative: {
        marketplace_conversion: 0.005, // 0.5% of viewers subscribe
        app_store_conversion: 0.003,
        monthly_churn: 0.08, // 8% monthly churn
        growth_rate: 0.15 // 15% month-over-month growth
      },
      realistic: {
        marketplace_conversion: 0.012, // 1.2% conversion
        app_store_conversion: 0.008,
        monthly_churn: 0.05, // 5% churn
        growth_rate: 0.25 // 25% MoM growth
      },
      optimistic: {
        marketplace_conversion: 0.025, // 2.5% conversion
        app_store_conversion: 0.015,
        monthly_churn: 0.03, // 3% churn
        growth_rate: 0.40 // 40% MoM growth
      }
    };

    const params = scenarios[scenario];

    // Pricing tiers (monthly)
    const pricing = {
      starter: 99,
      professional: 199,
      enterprise: 499
    };

    // Tier distribution assumption
    const tierDistribution = {
      starter: 0.50, // 50% on starter
      professional: 0.35, // 35% on professional
      enterprise: 0.15 // 15% on enterprise
    };

    // Calculate weighted average revenue per user
    const avgRevenuePerUser = 
      (pricing.starter * tierDistribution.starter) +
      (pricing.professional * tierDistribution.professional) +
      (pricing.enterprise * tierDistribution.enterprise);

    // Project 24 months
    const projections = [];
    let currentCustomers = 0;
    let totalRevenue = 0;

    const reachableMarket = squareMarketplace.appointment_businesses * squareMarketplace.marketplace_reach;

    for (let month = 1; month <= 24; month++) {
      // New customers from marketplace
      const newCustomers = Math.floor(
        reachableMarket * params.marketplace_conversion * (1 + (params.growth_rate * (month - 1) / 12))
      );

      // Churn
      const churned = Math.floor(currentCustomers * params.monthly_churn);

      // Net new
      currentCustomers = Math.max(0, currentCustomers + newCustomers - churned);

      // Revenue this month
      const mrr = currentCustomers * avgRevenuePerUser;
      totalRevenue += mrr;

      projections.push({
        month,
        customers: currentCustomers,
        new_customers: newCustomers,
        churned,
        mrr: Math.round(mrr),
        arr: Math.round(mrr * 12),
        cumulative_revenue: Math.round(totalRevenue)
      });
    }

    // Tier breakdown for final month
    const finalMonth = projections[projections.length - 1];
    const tierBreakdown = {
      starter: {
        customers: Math.round(finalMonth.customers * tierDistribution.starter),
        mrr: Math.round(finalMonth.customers * tierDistribution.starter * pricing.starter)
      },
      professional: {
        customers: Math.round(finalMonth.customers * tierDistribution.professional),
        mrr: Math.round(finalMonth.customers * tierDistribution.professional * pricing.professional)
      },
      enterprise: {
        customers: Math.round(finalMonth.customers * tierDistribution.enterprise),
        mrr: Math.round(finalMonth.customers * tierDistribution.enterprise * pricing.enterprise)
      }
    };

    // Key metrics
    const year1 = projections[11]; // Month 12
    const year2 = projections[23]; // Month 24

    return Response.json({
      scenario,
      projections,
      tier_breakdown: tierBreakdown,
      summary: {
        avg_revenue_per_user: Math.round(avgRevenuePerUser),
        year_1_customers: year1.customers,
        year_1_mrr: year1.mrr,
        year_1_arr: year1.arr,
        year_2_customers: year2.customers,
        year_2_mrr: year2.mrr,
        year_2_arr: year2.arr,
        total_24mo_revenue: year2.cumulative_revenue
      },
      assumptions: {
        market_size: squareMarketplace.appointment_businesses,
        reachable: Math.round(reachableMarket),
        conversion_rate: params.marketplace_conversion * 100,
        churn_rate: params.monthly_churn * 100,
        growth_rate: params.growth_rate * 100
      }
    });

  } catch (error) {
    console.error('Revenue forecast error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});