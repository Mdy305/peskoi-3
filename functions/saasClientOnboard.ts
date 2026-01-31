import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { business_name, owner_email, owner_name, website_url, subscription_tier, agency_id } = await req.json();

    // Generate unique widget client ID
    const widgetClientId = `peskoi_${Date.now()}_${Math.random().toString(36).substring(7)}`;

    // Create SaaS client record
    const saasClient = await base44.asServiceRole.entities.SaasClient.create({
      agency_id: agency_id || null,
      business_name,
      owner_email: owner_email || user.email,
      owner_name: owner_name || user.full_name,
      website_url,
      subscription_tier: subscription_tier || 'trial',
      subscription_status: 'active',
      monthly_fee: subscription_tier === 'starter' ? 99 : subscription_tier === 'professional' ? 199 : subscription_tier === 'enterprise' ? 499 : 0,
      widget_client_id: widgetClientId,
      widget_enabled: true,
      trial_ends_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      onboarding_completed: false
    });

    // Generate embed script
    const embedScript = `<!-- PESKOI AI Concierge Widget -->
<script>
  (function() {
    window.PeskoiConfig = {
      clientId: '${widgetClientId}',
      apiUrl: '${Deno.env.get('BASE44_APP_URL') || 'https://your-app.base44.run'}'
    };
    const script = document.createElement('script');
    script.src = window.PeskoiConfig.apiUrl + '/widget.js';
    script.async = true;
    document.body.appendChild(script);
  })();
</script>`;

    return Response.json({
      success: true,
      client_id: saasClient.id,
      widget_client_id: widgetClientId,
      embed_script: embedScript,
      next_step: 'connect_square'
    });

  } catch (error) {
    console.error('Onboarding error:', error);
    return Response.json(
      { error: error.message || 'Failed to onboard client' },
      { status: 500 }
    );
  }
});