// LOLA™ Voice Flow Test Harness
// Production validation tests for brain.ts integration

import { createClientFromRequest } from 'npm:@base44/sdk@0.8.6';
import { resetCircuitBreaker } from './lolaUtils/fallbacks.ts';

interface TestResult {
    name: string;
    status: 'pass' | 'fail' | 'skip';
    duration: number;
    error?: string;
    details?: any;
}

Deno.serve(async (req) => {
    try {
        const base44 = createClientFromRequest(req);
        const user = await base44.auth.me();

        if (!user) {
            return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const results: TestResult[] = [];

        console.log('=== LOLA Voice Flow Tests ===\n');

        // Test 1: Basic Query -> Response Flow
        results.push(await testBasicFlow(base44, user.id));

        // Test 2: Conversation Continuity
        results.push(await testConversationContinuity(base44, user.id));

        // Test 3: Fallback Handling
        results.push(await testFallbackResponse(base44, user.id));

        // Test 4: Circuit Breaker (simulated)
        results.push(await testCircuitBreakerSimulation());

        // Test 5: Monitoring Integration
        results.push(await testMonitoringLogs(base44, user.id));

        // Summary
        const summary = {
            total: results.length,
            passed: results.filter(r => r.status === 'pass').length,
            failed: results.filter(r => r.status === 'fail').length,
            skipped: results.filter(r => r.status === 'skip').length
        };

        console.log('\n=== Test Summary ===');
        console.log(`Total: ${summary.total}`);
        console.log(`Passed: ${summary.passed}`);
        console.log(`Failed: ${summary.failed}`);
        console.log(`Skipped: ${summary.skipped}`);

        return Response.json({
            success: summary.failed === 0,
            summary,
            results
        });

    } catch (error) {
        console.error('Test harness error:', error);
        return Response.json({
            success: false,
            error: error.message
        }, { status: 500 });
    }
});

async function testBasicFlow(base44: any, userId: string): Promise<TestResult> {
    const start = Date.now();

    try {
        console.log('Test 1: Basic Query -> Response Flow');

        const response = await base44.functions.invoke('brain', {
            text: 'Show me today\'s bookings',
            conversation_id: `test_${Date.now()}`,
            stream: false,
            voice: false
        });

        if (!response.data) {
            throw new Error('No response data received');
        }

        console.log('✓ Basic flow succeeded');

        return {
            name: 'Basic Query -> Response Flow',
            status: 'pass',
            duration: Date.now() - start,
            details: { responseType: typeof response.data }
        };
    } catch (error) {
        console.log('✗ Basic flow failed:', error.message);
        return {
            name: 'Basic Query -> Response Flow',
            status: 'fail',
            duration: Date.now() - start,
            error: error.message
        };
    }
}

async function testConversationContinuity(base44: any, userId: string): Promise<TestResult> {
    const start = Date.now();

    try {
        console.log('\nTest 2: Conversation Continuity');

        const conversationId = `test_continuity_${Date.now()}`;

        // First message
        await base44.functions.invoke('brain', {
            text: 'Find customer John Smith',
            conversation_id: conversationId,
            stream: false
        });

        // Second message (should have context from first)
        const response2 = await base44.functions.invoke('brain', {
            text: 'What appointments does he have?',
            conversation_id: conversationId,
            stream: false
        });

        // Check if conversation was persisted
        const messages = await base44.entities.ConversationMessage.filter({
            conversation_id: conversationId
        });

        if (messages.length < 2) {
            throw new Error(`Expected at least 2 messages, got ${messages.length}`);
        }

        console.log(`✓ Conversation continuity verified (${messages.length} messages)`);

        return {
            name: 'Conversation Continuity',
            status: 'pass',
            duration: Date.now() - start,
            details: { messageCount: messages.length }
        };
    } catch (error) {
        console.log('✗ Conversation continuity failed:', error.message);
        return {
            name: 'Conversation Continuity',
            status: 'fail',
            duration: Date.now() - start,
            error: error.message
        };
    }
}

async function testFallbackResponse(base44: any, userId: string): Promise<TestResult> {
    const start = Date.now();

    try {
        console.log('\nTest 3: Fallback Response');

        // This test would require simulating a backend failure
        // For now, we'll just verify the fallback functions exist
        const { getOfflineResponse } = await import('./lolaUtils/fallbacks.ts');

        const offlineMsg = getOfflineResponse('show me bookings');

        if (!offlineMsg || offlineMsg.length === 0) {
            throw new Error('Offline response is empty');
        }

        console.log(`✓ Fallback response: "${offlineMsg.substring(0, 50)}..."`);

        return {
            name: 'Fallback Response',
            status: 'pass',
            duration: Date.now() - start,
            details: { responseLength: offlineMsg.length }
        };
    } catch (error) {
        console.log('✗ Fallback response failed:', error.message);
        return {
            name: 'Fallback Response',
            status: 'fail',
            duration: Date.now() - start,
            error: error.message
        };
    }
}

async function testCircuitBreakerSimulation(): Promise<TestResult> {
    const start = Date.now();

    try {
        console.log('\nTest 4: Circuit Breaker Simulation');

        // Reset circuit breaker
        resetCircuitBreaker();

        const { getCircuitBreakerStatus } = await import('./lolaUtils/fallbacks.ts');

        const status = getCircuitBreakerStatus();

        if (status.state !== 'closed') {
            throw new Error(`Expected circuit to be closed, got ${status.state}`);
        }

        console.log('✓ Circuit breaker is in closed state');

        return {
            name: 'Circuit Breaker Simulation',
            status: 'pass',
            duration: Date.now() - start,
            details: { circuitState: status.state }
        };
    } catch (error) {
        console.log('✗ Circuit breaker test failed:', error.message);
        return {
            name: 'Circuit Breaker Simulation',
            status: 'fail',
            duration: Date.now() - start,
            error: error.message
        };
    }
}

async function testMonitoringLogs(base44: any, userId: string): Promise<TestResult> {
    const start = Date.now();

    try {
        console.log('\nTest 5: Monitoring Integration');

        // Test that monitoring utilities are importable and functional
        const { LolaMonitor, categorizeError } = await import('./lolaUtils/monitoring.ts');

        const monitor = new LolaMonitor();
        const metric = monitor.startRequest(userId, 'test_123');

        if (!metric.requestId || !metric.startTime) {
            throw new Error('Monitor did not create valid metric');
        }

        monitor.endRequest(metric, true, { intent: 'test' });

        // Test error categorization
        const networkError = categorizeError(new Error('fetch failed'));
        if (networkError.category !== 'network') {
            throw new Error(`Expected network category, got ${networkError.category}`);
        }

        console.log('✓ Monitoring integration verified');

        return {
            name: 'Monitoring Integration',
            status: 'pass',
            duration: Date.now() - start,
            details: { metricId: metric.requestId }
        };
    } catch (error) {
        console.log('✗ Monitoring integration failed:', error.message);
        return {
            name: 'Monitoring Integration',
            status: 'fail',
            duration: Date.now() - start,
            error: error.message
        };
    }
}
