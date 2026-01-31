import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';

// Smart platform detection from business email or website
Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { email, website_url } = await req.json();

    if (!email && !website_url) {
      return Response.json({ 
        detected: false,
        suggestions: ['square', 'fresha', 'vagaro']
      });
    }

    // AI-powered platform detection
    const res = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `Detect booking platform from business information:

Email: ${email || 'N/A'}
Website: ${website_url || 'N/A'}

Common patterns:
- Square: @squareup.com, square.site, @square.com
- Fresha: @fresha.com, fresha.com in URL
- Vagaro: @vagaro.com, vagaro.com in URL
- Mindbody: @mindbodyonline.com, mindbodyonline.com
- GlossGenius: @glossgenius.com, glossgenius.com
- Calendly: calendly.com in URL
- Wix: wixsite.com, @wix.com
- Boulevard: @joinblvd.com, boulevard.book.app

If you can't detect with HIGH confidence, return "unknown".
Return ONLY the platform name in lowercase, or "unknown".`,
      response_json_schema: {
        type: "object",
        properties: {
          platform: { type: "string" },
          confidence: { type: "string" }
        }
      }
    });

    const platform = res.platform?.toLowerCase();
    const confidence = res.confidence?.toLowerCase();

    if (platform === 'unknown' || confidence === 'low') {
      return Response.json({
        detected: false,
        platform: null,
        suggestions: ['square', 'fresha', 'vagaro', 'glossgenius', 'mindbody']
      });
    }

    return Response.json({
      detected: true,
      platform: platform,
      confidence: confidence,
      message: `Looks like you might be using ${platform.charAt(0).toUpperCase() + platform.slice(1)}! Want me to help you connect it?`
    });

  } catch (error) {
    console.error('Auto-detect error:', error);
    return Response.json({ 
      detected: false,
      suggestions: ['square', 'fresha', 'vagaro']
    }, { status: 500 });
  }
});