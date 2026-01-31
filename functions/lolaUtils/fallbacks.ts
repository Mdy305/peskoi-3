// LOLA™ Fallback Strategies
// Resilience patterns for production reliability

export interface RetryConfig {
    maxRetries: number;
    baseDelayMs: number;
    maxDelayMs: number;
}

export interface CircuitBreakerState {
    failures: number;
    lastFailureTime: number;
    state: 'closed' | 'open' | 'half_open';
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
    maxRetries: 3,
    baseDelayMs: 100,
    maxDelayMs: 2000
};

const CIRCUIT_BREAKER_CONFIG = {
    failureThreshold: 5,
    resetTimeoutMs: 30000, // 30 seconds
};

// Global circuit breaker state (in-memory, per function instance)
let circuitBreaker: CircuitBreakerState = {
    failures: 0,
    lastFailureTime: 0,
    state: 'closed'
};

/**
 * Retry a function with exponential backoff
 */
export async function withRetry<T>(
    fn: () => Promise<T>,
    config: RetryConfig = DEFAULT_RETRY_CONFIG
): Promise<T> {
    let lastError: any;

    for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;

            if (attempt < config.maxRetries) {
                // Calculate exponential backoff delay
                const delay = Math.min(
                    config.baseDelayMs * Math.pow(2, attempt),
                    config.maxDelayMs
                );

                console.log(`[Fallback] Retry attempt ${attempt + 1}/${config.maxRetries} after ${delay}ms`);
                await sleep(delay);
            }
        }
    }

    throw lastError;
}

/**
 * Execute with circuit breaker protection
 */
export async function withCircuitBreaker<T>(
    fn: () => Promise<T>
): Promise<T> {
    // Check circuit state
    updateCircuitBreakerState();

    if (circuitBreaker.state === 'open') {
        throw new Error('Circuit breaker is OPEN - fast failing to protect backend');
    }

    try {
        const result = await fn();

        // Success - reset failures
        if (circuitBreaker.state === 'half_open') {
            console.log('[CircuitBreaker] Half-open test succeeded, closing circuit');
            circuitBreaker.state = 'closed';
            circuitBreaker.failures = 0;
        }

        return result;
    } catch (error) {
        // Failure - increment counter
        circuitBreaker.failures++;
        circuitBreaker.lastFailureTime = Date.now();

        if (circuitBreaker.failures >= CIRCUIT_BREAKER_CONFIG.failureThreshold) {
            console.error('[CircuitBreaker] Threshold reached, opening circuit');
            circuitBreaker.state = 'open';
        }

        throw error;
    }
}

/**
 * Update circuit breaker state based on time
 */
function updateCircuitBreakerState() {
    if (circuitBreaker.state === 'open') {
        const timeSinceLastFailure = Date.now() - circuitBreaker.lastFailureTime;

        if (timeSinceLastFailure >= CIRCUIT_BREAKER_CONFIG.resetTimeoutMs) {
            console.log('[CircuitBreaker] Timeout elapsed, entering half-open state');
            circuitBreaker.state = 'half_open';
            circuitBreaker.failures = 0;
        }
    }
}

/**
 * Get circuit breaker status
 */
export function getCircuitBreakerStatus(): CircuitBreakerState {
    updateCircuitBreakerState();
    return { ...circuitBreaker };
}

/**
 * Offline response library for common queries
 */
const OFFLINE_RESPONSES: Record<string, string> = {
    // Booking queries
    'booking': "I'm having trouble connecting to the system right now. Please check the bookings page directly, or try again in a moment.",
    'schedule': "My connection is a bit spotty. You can view your schedule on the calendar page while I reconnect.",
    'appointment': "I can't access the booking system at the moment. Please refresh the page or check back in a few seconds.",

    // Customer queries
    'customer': "I'm unable to reach the customer database right now. Please use the search on the clients page.",
    'client': "My connection to client data is down. Try the clients page directly while I sort this out.",

    // Revenue/analytics
    'revenue': "I can't pull up financial data at the moment. Check the dashboard page for your latest numbers.",
    'analytics': "The analytics system isn't responding. Visit the dashboard to see your metrics.",
    'report': "I'm having trouble generating that report. Please try the reports page directly.",

    // Default
    'default': "I'm experiencing connection issues right now. Please try again in a few moments, or navigate to the relevant page directly."
};

/**
 * Get offline response based on query intent
 */
export function getOfflineResponse(query: string): string {
    const lowerQuery = query.toLowerCase();

    // Check for keywords
    for (const [keyword, response] of Object.entries(OFFLINE_RESPONSES)) {
        if (lowerQuery.includes(keyword)) {
            return response;
        }
    }

    return OFFLINE_RESPONSES.default;
}

/**
 * Graceful degradation - attempt operation with fallback
 */
export async function withFallback<T>(
    primaryFn: () => Promise<T>,
    fallbackFn: () => T
): Promise<T> {
    try {
        // Try circuit breaker + retry
        return await withCircuitBreaker(async () => {
            return await withRetry(primaryFn);
        });
    } catch (error) {
        console.warn('[Fallback] Primary function failed, using fallback:', error);
        return fallbackFn();
    }
}

/**
 * Sleep utility
 */
function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Reset circuit breaker (for testing)
 */
export function resetCircuitBreaker() {
    circuitBreaker = {
        failures: 0,
        lastFailureTime: 0,
        state: 'closed'
    };
}
