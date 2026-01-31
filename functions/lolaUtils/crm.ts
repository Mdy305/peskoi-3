
// CRM Helper for LOLA
// Fetches data from Square or internal DB

export async function getClient(base44: any, clientId: string) {
    // Try internal memory first
    const memories = await base44.entities.ClientMemory.filter({ client_id: clientId });
    const memory = memories[0] || {};

    // Try Square Customer
    let customer = null;
    // If clientId looks like a Square ID usually 20+ chars
    if (clientId.length > 10) {
        try {
            // This assumes we have a function to get single customer or filter
            // We can use list customers and find, or if we stored mapping
            const customersRes = await base44.functions.invoke('squareGetCustomers', {});
            const customers = customersRes.data?.customers || [];
            customer = customers.find((c: any) => c.id === clientId) || null;
        } catch (e) {
            console.error("Error fetching square customer", e);
        }
    }

    return {
        id: clientId,
        name: customer?.given_name || 'Valued Client',
        email: customer?.email_address,
        vipStatus: memory.behavior_pattern === 'vip',
        preferredServices: memory.preferences?.preferred_services || [],
        lastContact: memory.interaction_summary?.last_interaction || new Date(0).toISOString(),
        totalConversations: memory.interaction_summary?.total_interactions || 0,
        totalBookings: memory.interaction_summary?.successful_bookings || 0
    };
}
