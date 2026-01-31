import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get KPIs
    const kpisResponse = await base44.functions.invoke('getSquareKPIs', {});
    const kpis = kpisResponse.data;

    if (!kpis.success) {
      throw new Error('Failed to fetch KPIs');
    }

    // Get business info
    const connections = await base44.asServiceRole.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    const connection = connections[0];
    const merchantId = connection.merchant_id;

    const businesses = await base44.asServiceRole.entities.Business.filter({
      merchant_id: merchantId
    });

    const businessName = businesses[0]?.business_name || 'Your Business';

    // Build email HTML
    const emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #000; background: #fff; margin: 0; padding: 0; }
    .container { max-width: 600px; margin: 0 auto; padding: 40px 20px; }
    .header { border-bottom: 1px solid #e5e5e5; padding-bottom: 20px; margin-bottom: 30px; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 300; letter-spacing: 0.05em; }
    .header p { margin: 5px 0 0; font-size: 12px; color: #666; text-transform: uppercase; letter-spacing: 0.1em; }
    .metric { margin-bottom: 30px; }
    .metric-label { font-size: 11px; color: #999; text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 8px; }
    .metric-value { font-size: 32px; font-weight: 300; margin-bottom: 5px; }
    .metric-sub { font-size: 13px; color: #666; }
    .section { margin: 40px 0; padding-top: 30px; border-top: 1px solid #e5e5e5; }
    .section-title { font-size: 12px; color: #999; text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 20px; }
    .row { display: flex; justify-content: space-between; margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px solid #f5f5f5; }
    .row-label { font-size: 14px; color: #666; }
    .row-value { font-size: 14px; color: #000; font-weight: 500; }
    .footer { margin-top: 50px; padding-top: 30px; border-top: 1px solid #e5e5e5; font-size: 11px; color: #999; text-align: center; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>${businessName}</h1>
      <p>Daily Performance Report</p>
    </div>

    <div class="metric">
      <div class="metric-label">Today</div>
      <div class="metric-value">${kpis.kpis.today.bookings}</div>
      <div class="metric-sub">bookings · $${kpis.kpis.today.revenue.toFixed(0)} revenue</div>
    </div>

    <div class="section">
      <div class="section-title">Last 30 Days</div>
      <div class="row">
        <span class="row-label">Total Bookings</span>
        <span class="row-value">${kpis.kpis.last30Days.bookings}</span>
      </div>
      <div class="row">
        <span class="row-label">Revenue</span>
        <span class="row-value">$${kpis.kpis.last30Days.revenue.toFixed(0)}</span>
      </div>
      <div class="row">
        <span class="row-label">Avg Booking Value</span>
        <span class="row-value">$${kpis.kpis.last30Days.avgBookingValue}</span>
      </div>
      <div class="row">
        <span class="row-label">Client Retention Rate</span>
        <span class="row-value">${kpis.kpis.allTime.retentionRate}%</span>
      </div>
      <div class="row">
        <span class="row-label">No-Show Rate</span>
        <span class="row-value">${kpis.kpis.allTime.noShowRate}%</span>
      </div>
    </div>

    ${kpis.topServices.length > 0 ? `
    <div class="section">
      <div class="section-title">Top Services</div>
      ${kpis.topServices.map(s => `
        <div class="row">
          <span class="row-label">${s.name}</span>
          <span class="row-value">${s.count} bookings</span>
        </div>
      `).join('')}
    </div>
    ` : ''}

    <div class="footer">
      <p>PESKOI · Powered by Square</p>
      <p>Generated ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>
    </div>
  </div>
</body>
</html>
    `;

    // Send email via Core.SendEmail integration
    await base44.integrations.Core.SendEmail({
      to: user.email,
      subject: `${businessName} · Daily Report`,
      body: emailHtml
    });

    return Response.json({ 
      success: true,
      sent_to: user.email,
      report_date: new Date().toISOString().split('T')[0]
    });

  } catch (error) {
    console.error('Report generation error:', error);
    return Response.json({ 
      error: error.message 
    }, { status: 500 });
  }
});