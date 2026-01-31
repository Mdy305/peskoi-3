import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get canonical identity profile
    const profiles = await base44.entities.BusinessIdentityProfile.filter({
      created_by: user.email
    });

    if (!profiles || profiles.length === 0) {
      return Response.json({
        success: false,
        error: 'No identity profile found'
      }, { status: 400 });
    }

    const profile = profiles[0];
    const platforms = ['google', 'yelp', 'bing'];
    const issues = [];

    // Check each platform for citation consistency
    for (const platform of platforms) {
      const checkPrompt = `Search ${platform} for business: "${profile.canonical_name}"

Check if listing exists and verify:
- Business name matches: "${profile.canonical_name}"
- Phone matches: "${profile.phone}"
- Address matches: "${profile.address}"

Return: {
  "found": true/false,
  "name_match": true/false,
  "phone_match": true/false,
  "address_match": true/false,
  "discrepancies": ["list any issues found"]
}`;

      try {
        const result = await base44.integrations.Core.InvokeLLM({
          prompt: checkPrompt,
          add_context_from_internet: true,
          response_json_schema: {
            type: "object",
            properties: {
              found: { type: "boolean" },
              name_match: { type: "boolean" },
              phone_match: { type: "boolean" },
              address_match: { type: "boolean" },
              discrepancies: {
                type: "array",
                items: { type: "string" }
              }
            }
          }
        });

        // Determine status and issues
        let status = 'consistent';
        let issueDescription = null;
        let requiresAction = false;

        if (!result.found) {
          status = 'missing';
          issueDescription = `Listing not found on ${platform}`;
          requiresAction = true;
        } else if (result.discrepancies && result.discrepancies.length > 0) {
          status = 'discrepancy';
          issueDescription = result.discrepancies.join('; ');
          requiresAction = true;
        }

        // Log citation event
        await base44.asServiceRole.entities.CitationEvent.create({
          platform: platform,
          status: status,
          issue_description: issueDescription,
          field_affected: !result.name_match ? 'name' : !result.phone_match ? 'phone' : !result.address_match ? 'address' : null,
          requires_action: requiresAction,
          check_date: new Date().toISOString()
        });

        if (requiresAction) {
          issues.push({ platform, issue: issueDescription });
        }

      } catch (e) {
        console.error(`Citation check failed for ${platform}:`, e);
      }
    }

    // Log to Activity if issues found
    if (issues.length > 0) {
      await base44.asServiceRole.entities.Appointment.create({
        client_name: 'SYSTEM',
        appointment_date: new Date().toISOString().split('T')[0],
        appointment_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
        services: ['system'],
        status: 'scheduled',
        notes: 'Listing verification needed'
      });
    } else {
      await base44.asServiceRole.entities.Appointment.create({
        client_name: 'SYSTEM',
        appointment_date: new Date().toISOString().split('T')[0],
        appointment_time: new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }),
        services: ['system'],
        status: 'scheduled',
        notes: 'Listings synchronized'
      });
    }

    return Response.json({
      success: true,
      platforms_checked: platforms.length,
      issues_found: issues.length,
      issues: issues
    });

  } catch (error) {
    console.error('Verify citations error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});