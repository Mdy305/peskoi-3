import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    
    const user = await base44.auth.me();
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get OAuth token
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({
        error: 'SYSTEM BLOCKED — Square OAuth not connected'
      }, { status: 403 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    // Search for team members at location
    let accessToken = connection.access_token;
    let response = await fetch(`${baseUrl}/v2/team-members/search`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        query: {
          filter: {
            location_ids: [connection.location_id],
            status: 'ACTIVE'
          }
        }
      })
    });

    // Auto-refresh token if expired
    if (response.status === 401) {
      const refreshRes = await fetch('https://connect.squareup.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: Deno.env.get('SQUARE_APPLICATION_ID'),
          client_secret: Deno.env.get('SQUARE_APPLICATION_SECRET'),
          refresh_token: connection.refresh_token,
          grant_type: 'refresh_token'
        })
      });

      if (refreshRes.ok) {
        const tokenData = await refreshRes.json();
        await base44.asServiceRole.entities.SquareConnection.update(connection.id, {
          access_token: tokenData.access_token,
          refresh_token: tokenData.refresh_token,
          status: 'active'
        });
        accessToken = tokenData.access_token;

        response = await fetch(`${baseUrl}/v2/team-members/search`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Square-Version': '2024-12-18'
          },
          body: JSON.stringify({
            query: {
              filter: {
                location_ids: [connection.location_id],
                status: 'ACTIVE'
              }
            }
          })
        });
      }
    }

    if (!response.ok) {
      const error = await response.json();
      console.error('Square team members error:', error);
      return Response.json({
        error: 'Failed to fetch team members from Square',
        details: error
      }, { status: response.status });
    }

    const data = await response.json();
    
    const teamMembers = (data.team_members || []).map(member => ({
      id: member.id,
      name: `${member.given_name || ''} ${member.family_name || ''}`.trim(),
      email: member.email_address,
      phone: member.phone_number,
      status: member.status
    }));

    return Response.json({
      team_members: teamMembers,
      source: 'square'
    });

  } catch (error) {
    console.error('Square team members error:', error);
    return Response.json({
      error: error.message || 'Failed to get team members'
    }, { status: 500 });
  }
});