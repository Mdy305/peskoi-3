import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { url } = await req.json();

    if (!url || typeof url !== 'string') {
      return Response.json({ error: 'URL is required' }, { status: 400 });
    }

    // Fetch the website content
    const websiteResponse = await fetch(url);
    const html = await websiteResponse.text();

    // Use AI to analyze and extract structured data
    const analysisPrompt = `You are a website analyzer for SALON CONCIERGE™. Analyze this salon website and extract ALL available information in structured JSON format.

Website URL: ${url}
HTML Content:
${html.substring(0, 50000)}

Extract and return the following in JSON format:

{
  "business_name": "exact business name",
  "location": "full address or city/neighborhood",
  "phone": "phone number if found",
  "email": "email if found",
  "business_hours": {
    "monday": "9:00 AM - 6:00 PM or null if closed",
    "tuesday": "...",
    "wednesday": "...",
    "thursday": "...",
    "friday": "...",
    "saturday": "...",
    "sunday": "..."
  },
  "services": [
    {
      "name": "service name",
      "description": "service description",
      "price": "starting price if available (e.g., 'From $75', '$150', or 'needs confirmation')",
      "duration": "duration if available (e.g., '45 min', '2 hours')"
    }
  ],
  "pricing": {
    "currency": "USD, EUR, etc.",
    "price_range": "$ to $$$$ or specific range",
    "deposit_required": true/false
  },
  "policies": {
    "cancellation": "cancellation policy text or null",
    "deposit": "deposit policy text or null",
    "no_show": "no-show policy text or null"
  },
  "brand_voice": {
    "tone": "luxury, casual, medical, glam, minimalist, etc.",
    "personality": ["adjectives like sophisticated, warm, edgy, etc."],
    "keywords": ["recurring words that define brand"],
    "communication_style": "formal/casual/conversational"
  },
  "target_clientele": "who they serve: young professionals, families, high-end, etc.",
  "voice_search_keywords": ["natural phrases clients use to find this business"],
  "local_context": {
    "neighborhood_mentions": ["areas/neighborhoods mentioned"],
    "nearby_landmarks": ["landmarks referenced on site"],
    "local_positioning": "how they position themselves locally"
  },
  "stylists": [
    {
      "name": "stylist name",
      "specialty": "specialty or role if mentioned"
    }
  ],
  "social_links": {
    "instagram": "url or null",
    "facebook": "url or null",
    "tiktok": "url or null"
  },
  "booking_provider": "Square, Booksy, Vagaro, Acuity, custom, or 'unknown'",
  "booking_link": "direct booking URL if found",
  "geo_location": {
    "city": "city name",
    "state": "state/province",
    "country": "country",
    "neighborhood": "specific area if mentioned"
  },
  "missing_data": ["list of missing critical info like 'pricing', 'hours', 'phone', etc."],
  "seo_issues": ["missing meta descriptions", "no structured data", etc. or empty array],
  "review_presence": {
    "google": true/false,
    "yelp": true/false,
    "other": "platform names"
  }
}

IMPORTANT RULES:
- Extract ONLY information actually present on the website
- Mark missing prices as "needs confirmation", never guess
- If data is unclear or missing, set it to null or empty array
- Be precise with business hours
- Identify the booking system if visible
- Detect brand positioning from language, imagery descriptions, pricing tier
- Look for policy pages, FAQ, about sections
- Extract stylist info from team/about pages
- Note if critical info is missing for salon operations`;

    const aiResponse = await base44.integrations.Core.InvokeLLM({
      prompt: analysisPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          business_name: { type: "string" },
          location: { type: "string" },
          phone: { type: "string" },
          email: { type: "string" },
          business_hours: {
            type: "object",
            properties: {
              monday: { type: ["string", "null"] },
              tuesday: { type: ["string", "null"] },
              wednesday: { type: ["string", "null"] },
              thursday: { type: ["string", "null"] },
              friday: { type: ["string", "null"] },
              saturday: { type: ["string", "null"] },
              sunday: { type: ["string", "null"] }
            }
          },
          services: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                description: { type: "string" },
                price: { type: "string" },
                duration: { type: "string" }
              }
            }
          },
          pricing: {
            type: "object",
            properties: {
              currency: { type: "string" },
              price_range: { type: "string" },
              deposit_required: { type: "boolean" }
            }
          },
          policies: {
            type: "object",
            properties: {
              cancellation: { type: ["string", "null"] },
              deposit: { type: ["string", "null"] },
              no_show: { type: ["string", "null"] }
            }
          },
          brand_voice: {
            type: "object",
            properties: {
              tone: { type: "string" },
              personality: { type: "array", items: { type: "string" } },
              keywords: { type: "array", items: { type: "string" } },
              communication_style: { type: "string" }
            }
          },
          target_clientele: { type: "string" },
          voice_search_keywords: {
            type: "array",
            items: { type: "string" }
          },
          local_context: {
            type: "object",
            properties: {
              neighborhood_mentions: { type: "array", items: { type: "string" } },
              nearby_landmarks: { type: "array", items: { type: "string" } },
              local_positioning: { type: "string" }
            }
          },
          stylists: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                specialty: { type: "string" }
              }
            }
          },
          social_links: {
            type: "object",
            properties: {
              instagram: { type: ["string", "null"] },
              facebook: { type: ["string", "null"] },
              tiktok: { type: ["string", "null"] }
            }
          },
          booking_provider: { type: "string" },
          booking_link: { type: ["string", "null"] },
          geo_location: {
            type: "object",
            properties: {
              city: { type: "string" },
              state: { type: "string" },
              country: { type: "string" },
              neighborhood: { type: "string" }
            }
          },
          missing_data: {
            type: "array",
            items: { type: "string" }
          },
          seo_issues: {
            type: "array",
            items: { type: "string" }
          },
          review_presence: {
            type: "object",
            properties: {
              google: { type: "boolean" },
              yelp: { type: "boolean" },
              other: { type: "string" }
            }
          }
        }
      }
    });

    return Response.json(aiResponse);

  } catch (error) {
    console.error('Analysis error:', error);
    return Response.json(
      { error: error.message || 'Failed to analyze website' },
      { status: 500 }
    );
  }
});