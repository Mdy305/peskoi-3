import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import { Shield, CheckCircle2, AlertCircle, Lock, Activity, Filter } from "lucide-react";

export default function ComplianceDashboard() {
  const [timeRange, setTimeRange] = useState('24h');
  const [actionFilter, setActionFilter] = useState('all');

  const { data: auditLogs, isLoading } = useQuery({
    queryKey: ['auditLogs', timeRange, actionFilter],
    queryFn: async () => {
      const logs = await base44.entities.AuditLog.list('-timestamp', 100);
      return logs.filter(log => {
        if (actionFilter !== 'all' && !log.action_type.startsWith(actionFilter)) return false;
        return true;
      });
    }
  });

  const lolaActions = auditLogs?.filter(log => log.actor === 'LOLA') || [];
  const successRate = lolaActions.length > 0 
    ? (lolaActions.filter(a => a.outcome === 'success').length / lolaActions.length * 100).toFixed(1)
    : 0;

  const stats = {
    total: lolaActions.length,
    success: lolaActions.filter(a => a.outcome === 'success').length,
    failed: lolaActions.filter(a => a.outcome === 'failure').length,
    avgDuration: lolaActions.length > 0
      ? Math.round(lolaActions.reduce((sum, a) => sum + (a.duration_ms || 0), 0) / lolaActions.length)
      : 0
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Activity className="w-6 h-6 animate-spin text-white/40" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-7xl mx-auto px-6 py-20">
        
        {/* Header */}
        <div className="flex items-center gap-3 mb-12">
          <Shield className="w-6 h-6 text-white/60" />
          <h1 className="text-2xl font-light tracking-[0.2em]">COMPLIANCE & AUDIT</h1>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-4 gap-4 mb-12">
          <div className="border border-white/[0.08] p-6">
            <p className="text-xs text-white/40 mb-2 tracking-wide">TOTAL ACTIONS</p>
            <p className="text-3xl font-light">{stats.total}</p>
          </div>
          <div className="border border-white/[0.08] p-6">
            <p className="text-xs text-white/40 mb-2 tracking-wide">SUCCESS RATE</p>
            <p className="text-3xl font-light text-green-500">{successRate}%</p>
          </div>
          <div className="border border-white/[0.08] p-6">
            <p className="text-xs text-white/40 mb-2 tracking-wide">FAILED</p>
            <p className="text-3xl font-light text-red-500">{stats.failed}</p>
          </div>
          <div className="border border-white/[0.08] p-6">
            <p className="text-xs text-white/40 mb-2 tracking-wide">AVG DURATION</p>
            <p className="text-3xl font-light">{stats.avgDuration}ms</p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex gap-4 mb-8">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="bg-black border border-white/[0.08] px-4 py-2 text-sm focus:outline-none focus:border-white/20"
          >
            <option value="all">All Actions</option>
            <option value="lola">LOLA Actions</option>
            <option value="booking">Bookings</option>
            <option value="oauth">OAuth</option>
            <option value="webhook">Webhooks</option>
          </select>
        </div>

        {/* Compliance Indicators */}
        <div className="border border-white/[0.08] p-6 mb-8">
          <h2 className="text-sm tracking-[0.15em] mb-6 text-white/60">MARKETPLACE COMPLIANCE</h2>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                <span className="text-sm">OAuth-Based Authentication</span>
              </div>
              <Lock className="w-4 h-4 text-white/20" />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                <span className="text-sm">Tenant Isolation</span>
              </div>
              <Lock className="w-4 h-4 text-white/20" />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                <span className="text-sm">PII Sanitization</span>
              </div>
              <Lock className="w-4 h-4 text-white/20" />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                <span className="text-sm">Role-Based Access Control</span>
              </div>
              <Lock className="w-4 h-4 text-white/20" />
            </div>
          </div>
        </div>

        {/* Audit Log */}
        <div className="border border-white/[0.08]">
          <div className="border-b border-white/[0.08] p-6">
            <h2 className="text-sm tracking-[0.15em] text-white/60">AUDIT LOG</h2>
          </div>
          <div className="divide-y divide-white/[0.08]">
            {lolaActions.map((log) => (
              <div key={log.id} className="p-6 hover:bg-white/[0.02] transition-colors">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    {log.outcome === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-green-500" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-500" />
                    )}
                    <span className="text-sm font-medium">{log.action_type}</span>
                  </div>
                  <span className="text-xs text-white/40">
                    {new Date(log.timestamp).toLocaleString()}
                  </span>
                </div>
                
                <div className="grid grid-cols-2 gap-4 text-xs text-white/60">
                  <div>
                    <span className="text-white/40">Actor:</span> {log.actor}
                  </div>
                  {log.emotion_detected && (
                    <div>
                      <span className="text-white/40">Emotion:</span> {log.emotion_detected}
                    </div>
                  )}
                  {log.confidence_score && (
                    <div>
                      <span className="text-white/40">Confidence:</span> {(log.confidence_score * 100).toFixed(0)}%
                    </div>
                  )}
                  {log.duration_ms && (
                    <div>
                      <span className="text-white/40">Duration:</span> {log.duration_ms}ms
                    </div>
                  )}
                  {log.trigger && (
                    <div>
                      <span className="text-white/40">Trigger:</span> {log.trigger}
                    </div>
                  )}
                  {log.client_id_hash && (
                    <div>
                      <span className="text-white/40">Client:</span> {log.client_id_hash}
                    </div>
                  )}
                </div>

                {log.error_message && (
                  <div className="mt-3 text-xs text-red-400 bg-red-500/10 p-3 border border-red-500/20">
                    {log.error_message}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}