import { createClientFromRequest } from 'npm:@base44/sdk@0.8.4';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();

    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get Square connection
    const connections = await base44.entities.SquareConnection.filter({
      created_by: user.email,
      status: 'active'
    });

    if (!connections || connections.length === 0) {
      return Response.json({
        success: false,
        error: 'Square not connected'
      }, { status: 400 });
    }

    const connection = connections[0];
    const squareEnv = connection.is_sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';

    // Fetch catalog items (products)
    const catalogResponse = await fetch(`${squareEnv}/v2/catalog/list?types=ITEM`, {
      method: 'GET',
      headers: {
        'Square-Version': '2024-12-18',
        'Authorization': `Bearer ${connection.access_token}`,
        'Content-Type': 'application/json'
      }
    });

    if (!catalogResponse.ok) {
      return Response.json({
        success: false,
        error: 'Failed to fetch catalog'
      }, { status: 500 });
    }

    const catalogData = await catalogResponse.json();
    const items = catalogData.objects || [];

    // Fetch orders from last 90 days
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);

    const ordersResponse = await fetch(`${squareEnv}/v2/orders/search`, {
      method: 'POST',
      headers: {
        'Square-Version': '2024-12-18',
        'Authorization': `Bearer ${connection.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        location_ids: [connection.location_id],
        query: {
          filter: {
            date_time_filter: {
              created_at: {
                start_at: ninetyDaysAgo.toISOString()
              }
            }
          }
        },
        limit: 500
      })
    });

    const ordersData = ordersResponse.ok ? await ordersResponse.json() : { orders: [] };
    const orders = ordersData.orders || [];

    // Analyze each product
    const insights = [];

    for (const item of items) {
      const itemId = item.id;
      const itemName = item.item_data?.name || 'Unknown Product';
      const category = item.item_data?.category_id || 'uncategorized';

      // Count sales in last 30 and 90 days
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

      let sold30d = 0;
      let sold90d = 0;
      let lastSaleDate = null;

      for (const order of orders) {
        const orderDate = new Date(order.created_at);
        const lineItems = order.line_items || [];

        for (const lineItem of lineItems) {
          if (lineItem.catalog_object_id === itemId) {
            const quantity = parseInt(lineItem.quantity) || 0;
            sold90d += quantity;

            if (orderDate >= thirtyDaysAgo) {
              sold30d += quantity;
            }

            if (!lastSaleDate || orderDate > lastSaleDate) {
              lastSaleDate = orderDate;
            }
          }
        }
      }

      // Get current inventory count
      const inventoryResponse = await fetch(`${squareEnv}/v2/inventory/counts/batch-retrieve`, {
        method: 'POST',
        headers: {
          'Square-Version': '2024-12-18',
          'Authorization': `Bearer ${connection.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          catalog_object_ids: [itemId],
          location_ids: [connection.location_id]
        })
      });

      let currentStock = 0;
      if (inventoryResponse.ok) {
        const inventoryData = await inventoryResponse.json();
        const counts = inventoryData.counts || [];
        currentStock = counts.reduce((sum, count) => sum + parseFloat(count.quantity || 0), 0);
      }

      // Calculate velocity
      let velocity = 'stagnant';
      if (sold30d === 0) {
        velocity = 'stagnant';
      } else if (sold30d >= 20) {
        velocity = 'fast';
      } else if (sold30d >= 5) {
        velocity = 'moderate';
      } else {
        velocity = 'slow';
      }

      // Calculate predicted days remaining
      const avgDailySales = sold30d / 30;
      const predictedDays = avgDailySales > 0 ? Math.floor(currentStock / avgDailySales) : 999;

      // Determine status and reorder recommendation
      let status = 'optimal';
      let reorderRecommended = false;
      let suggestedQuantity = 0;

      if (currentStock === 0) {
        status = 'critical';
        reorderRecommended = true;
        suggestedQuantity = Math.max(sold30d * 2, 10);
      } else if (predictedDays <= 7 && velocity !== 'stagnant') {
        status = 'low';
        reorderRecommended = true;
        suggestedQuantity = Math.max(sold30d * 1.5, 5);
      } else if (predictedDays <= 14 && velocity === 'fast') {
        status = 'low';
        reorderRecommended = true;
        suggestedQuantity = sold30d * 2;
      } else if (currentStock > sold90d * 2 && velocity === 'stagnant') {
        status = 'excess';
      } else if (sold30d === 0 && sold90d === 0) {
        status = 'stagnant';
      }

      // Create or update insight
      const existing = await base44.entities.InventoryInsight.filter({
        square_product_id: itemId,
        created_by: user.email
      });

      const insightData = {
        square_product_id: itemId,
        product_name: itemName,
        category: category,
        current_stock: currentStock,
        predicted_days_remaining: predictedDays,
        velocity: velocity,
        reorder_recommended: reorderRecommended,
        suggested_quantity: Math.round(suggestedQuantity),
        last_sale_date: lastSaleDate ? lastSaleDate.toISOString().split('T')[0] : null,
        total_sold_30d: sold30d,
        total_sold_90d: sold90d,
        status: status,
        analysis_date: new Date().toISOString()
      };

      if (existing.length > 0) {
        await base44.asServiceRole.entities.InventoryInsight.update(existing[0].id, insightData);
        insights.push({ ...insightData, id: existing[0].id });
      } else {
        const created = await base44.asServiceRole.entities.InventoryInsight.create(insightData);
        insights.push(created);
      }
    }

    // Count actionable insights
    const reorderCount = insights.filter(i => i.reorder_recommended).length;
    const criticalCount = insights.filter(i => i.status === 'critical').length;
    const stagnantCount = insights.filter(i => i.status === 'stagnant').length;

    return Response.json({
      success: true,
      products_analyzed: insights.length,
      reorder_recommended: reorderCount,
      critical_stock: criticalCount,
      stagnant_items: stagnantCount
    });

  } catch (error) {
    console.error('Analyze inventory error:', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});