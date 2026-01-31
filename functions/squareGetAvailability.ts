import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { service_variation_id, team_member_id, start_date, end_date } = await req.json();

    if (!service_variation_id || !start_date) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (connections.length === 0) {
      return Response.json({ error: 'SYSTEM BLOCKED — Square OAuth not connected' }, { status: 403 });
    }

    const connection = connections[0];
    const baseUrl = connection.is_sandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';

    const searchBody = {
      query: {
        filter: {
          location_id: connection.location_id,
          segment_filters: [
            {
              service_variation_id: service_variation_id
            }
          ],
          start_at_range: {
            start_at: start_date,
            end_at: end_date || new Date(new Date(start_date).getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
          }
        }
      }
    };

    if (team_member_id) {
      searchBody.query.filter.segment_filters[0].team_member_id_filter = {
        any: [team_member_id]
      };
    }

    let accessToken = connection.access_token;
    let response = await fetch(`${baseUrl}/v2/bookings/availability/search`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify(searchBody)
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

        response = await fetch(`${baseUrl}/v2/bookings/availability/search`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Square-Version': '2024-12-18'
          },
          body: JSON.stringify(searchBody)
        });
      }
    }

    if (!response.ok) {
      const error = await response.json();
      console.error('Square availability error:', error);
      return Response.json({ error: 'Failed to fetch availability', details: error }, { status: response.status });
    }

    const data = await response.json();

    return Response.json({
      availabilities: data.availabilities || [],
      source: 'square'
    });

  } catch (error) {
    console.error('Get availability error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});