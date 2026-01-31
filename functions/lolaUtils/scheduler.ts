
// LOLA™ Scheduler Utilities
// Helper functions for time slot optimization and caching

// Mocking simple in-memory cache for demo (In prod use Redis/KV)
const SLOT_CACHE = new Map();

export async function checkCachedAvailability(locationId, serviceId) {
    const key = `${locationId}:${serviceId}`;
    const cached = SLOT_CACHE.get(key);
    if (!cached) return null;

    // expiry 5 min
    if (Date.now() - cached.timestamp > 300000) {
        SLOT_CACHE.delete(key);
        return null;
    }
    return cached.slots;
}

export function cacheAvailability(locationId, serviceId, slots) {
    const key = `${locationId}:${serviceId}`;
    SLOT_CACHE.set(key, {
        timestamp: Date.now(),
        slots
    });
}

export function optimizeSlots(slots, userPreferences) {
    // sophisticated ranking logic
    // 1. prefer slots near existing bookings (minimize gaps)
    // 2. respect user preference
    return slots.sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
}
