import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get business data
    const businesses = await base44.entities.Business.filter({
      created_by: user.email
    });

    if (!businesses || businesses.length === 0) {
      return Response.json({
        success: false,
        error: 'No business configured'
      }, { status: 400 });
    }

    const business = businesses[0];

    // Get Square connection for location data
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    let squareLocation = null;
    if (connections && connections.length > 0) {
      const connection = connections[0];
      const squareEnv = connection.is_sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';

      const locationResponse = await fetch(`${squareEnv}/v2/locations/${connection.location_id}`, {
        headers: {
          'Square-Version': '2024-12-18',
          'Authorization': `Bearer ${connection.access_token}`
        }
      });

      if (locationResponse.ok) {
        const data = await locationResponse.json();
        squareLocation = data.location;
      }
    }

    // Get services from Square
    const servicesResponse = await base44.functions.invoke('squareGetServices', {});
    const services = servicesResponse.data?.services || [];
    const servicesList = services.slice(0, 5).map(s => s.name);

    // Generate natural description using AI
    const descriptionPrompt = `Create a natural, editorial business description for this salon.

Business Name: ${business.business_name}
Type: ${business.business_type}
Services: ${servicesList.join(', ')}
Brand Voice: ${business.brand_dna ? JSON.stringify(business.brand_dna.tone) : 'luxury'}

Write a single sentence that:
- Sounds natural when spoken by Siri or Alexa
- Uses location references if provided
- Captures the brand essence
- NO keyword stuffing
- NO generic phrases
- Describes it as a PLACE, not a listing

Example: "A luxury hair salon on Sunset Drive, known for French balayage."

Return ONLY the description, no extra text.`;

    const naturalDescription = await base44.integrations.Core.InvokeLLM({
      prompt: descriptionPrompt
    });

    // Generate pronunciation guide
    const pronunciationPrompt = `How would a voice assistant pronounce "${business.business_name}"?

Return phonetic pronunciation: {"pronunciation": "phonetic spelling"}`;

    const pronunciation = await base44.integrations.Core.InvokeLLM({
      prompt: pronunciationPrompt,
      response_json_schema: {
        type: "object",
        properties: {
          pronunciation: { type: "string" }
        }
      }
    });

    // Extract landmarks from address if available
    let landmarks = [];
    if (squareLocation?.address) {
      const landmarkPrompt = `Identify 2-3 well-known landmarks near this address for voice directions:

Address: ${JSON.stringify(squareLocation.address)}

Return: {"landmarks": ["landmark1", "landmark2"]}`;

      const landmarkData = await base44.integrations.Core.InvokeLLM({
        prompt: landmarkPrompt,
        add_context_from_internet: true,
        response_json_schema: {
          type: "object",
          properties: {
            landmarks: {
              type: "array",
              items: { type: "string" }
            }
          }
        }
      });

      landmarks = landmarkData.landmarks || [];
    }

    // Create or update identity profile
    const existing = await base44.entities.BusinessIdentityProfile.filter({
      created_by: user.email
    });

    const profileData = {
      canonical_name: business.business_name,
      category: `Luxury ${business.business_type.charAt(0).toUpperCase() + business.business_type.slice(1)}`,
      address: squareLocation?.address ? 
        `${squareLocation.address.address_line_1 || ''}, ${squareLocation.address.locality || ''}, ${squareLocation.address.administrative_district_level_1 || ''} ${squareLocation.address.postal_code || ''}`.trim() : 
        business.address || null,
      phone: business.phone || squareLocation?.phone_number || null,
      website: business.website_url || null,
      hours: business.business_hours || {},
      services_summary: servicesList,
      natural_description: naturalDescription.trim(),
      pronunciation_guide: pronunciation.pronunciation,
      location_landmarks: landmarks,
      last_verified: new Date().toISOString()
    };

    let profile;
    if (existing.length > 0) {
      await base44.asServiceRole.entities.BusinessIdentityProfile.update(existing[0].id, profileData);
      profile = { ...profileData, id: existing[0].id };
    } else {
      profile = await base44.asServiceRole.entities.BusinessIdentityProfile.create(profileData);
    }

    return Response.json({
      success: true,
      profile: profile
    });

  } catch (error) {
    console.error('Generate business identity error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});