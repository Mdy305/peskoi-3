// LOLA™ Monitoring & Observability
// Structured logging for PESKOI_BRAIN invocations

export interface MonitoringMetrics {
    requestId: string;
    userId: string;
    conversationId?: string;
    startTime: number;
    endTime?: number;
    duration?: number;
    status: 'success' | 'error' | 'timeout' | 'circuit_open';
    errorCategory?: 'network' | 'auth' | 'backend' | 'timeout' | 'unknown';
    errorMessage?: string;
    brainAgent?: string;
    intent?: string;
    tokenCount?: number;
}

export class LolaMonitor {
    private metrics: MonitoringMetrics[] = [];

    startRequest(userId: string, conversationId?: string): MonitoringMetrics {
        const metric: MonitoringMetrics = {
            requestId: `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            userId,
            conversationId,
            startTime: Date.now(),
            status: 'success'
        };

        this.metrics.push(metric);
        return metric;
    }

    endRequest(
        metric: MonitoringMetrics,
        success: boolean,
        details?: {
            errorCategory?: string;
            errorMessage?: string;
            brainAgent?: string;
            intent?: string;
            tokenCount?: number;
        }
    ): MonitoringMetrics {
        metric.endTime = Date.now();
        metric.duration = metric.endTime - metric.startTime;
        metric.status = success ? 'success' : 'error';

        if (details) {
            if (details.errorCategory) {
                metric.errorCategory = details.errorCategory as any;
            }
            if (details.errorMessage) {
                metric.errorMessage = details.errorMessage;
            }
            if (details.brainAgent) {
                metric.brainAgent = details.brainAgent;
            }
            if (details.intent) {
                metric.intent = details.intent;
            }
            if (details.tokenCount) {
                metric.tokenCount = details.tokenCount;
            }
        }

        this.logMetric(metric);
        return metric;
    }

    private logMetric(metric: MonitoringMetrics) {
        const logEntry = {
            timestamp: new Date(metric.startTime).toISOString(),
            requestId: metric.requestId,
            userId: metric.userId,
            conversationId: metric.conversationId,
            duration: metric.duration,
            status: metric.status,
            errorCategory: metric.errorCategory,
            brainAgent: metric.brainAgent,
            intent: metric.intent,
            tokenCount: metric.tokenCount
        };

        if (metric.status === 'success') {
            console.log('[LolaMonitor] Success:', JSON.stringify(logEntry));
        } else {
            console.error('[LolaMonitor] Error:', JSON.stringify({
                ...logEntry,
                errorMessage: metric.errorMessage
            }));
        }
    }

    getMetrics(): MonitoringMetrics[] {
        return [...this.metrics];
    }

    getAggregateStats() {
        const total = this.metrics.length;
        const successful = this.metrics.filter(m => m.status === 'success').length;
        const failed = total - successful;
        const avgDuration = this.metrics
            .filter(m => m.duration)
            .reduce((sum, m) => sum + (m.duration || 0), 0) / total;

        const errorCategories = this.metrics
            .filter(m => m.errorCategory)
            .reduce((acc, m) => {
                acc[m.errorCategory!] = (acc[m.errorCategory!] || 0) + 1;
                return acc;
            }, {} as Record<string, number>);

        return {
            total,
            successful,
            failed,
            successRate: total > 0 ? (successful / total * 100).toFixed(2) + '%' : '0%',
            avgDuration: avgDuration.toFixed(2) + 'ms',
            errorCategories
        };
    }
}

export function categorizeError(error: any): { category: string; message: string } {
    const errorStr = error?.message || error?.toString() || 'Unknown error';

    // Network errors
    if (errorStr.includes('fetch') || errorStr.includes('network') || errorStr.includes('ECONNREFUSED')) {
        return { category: 'network', message: errorStr };
    }

    // Auth errors
    if (errorStr.includes('Unauthorized') || errorStr.includes('401') || errorStr.includes('403')) {
        return { category: 'auth', message: errorStr };
    }

    // Timeout errors
    if (errorStr.includes('timeout') || errorStr.includes('ETIMEDOUT')) {
        return { category: 'timeout', message: errorStr };
    }

    // Backend errors
    if (errorStr.includes('500') || errorStr.includes('PESKOI_BRAIN') || errorStr.includes('invocation')) {
        return { category: 'backend', message: errorStr };
    }

    return { category: 'unknown', message: errorStr };
}
