import React from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

export default function LolaIntelligence() {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["proactiveIntelligence"],
    queryFn: async () => {
      const res = await base44.functions.invoke('lolaProactiveIntelligence', {});
      return res.data;
    },
    refetchInterval: 300000
  });

  const { data: coachingData, isLoading: coachingLoading } = useQuery({
    queryKey: ["businessCoaching"],
    queryFn: async () => {
      const res = await base44.functions.invoke('lolaBusinessCoach', {});
      return res.data;
    },
    refetchInterval: 600000
  });

  const executeSequenceMutation = useMutation({
    mutationFn: (sequence) => base44.functions.invoke('lolaExecuteSequence', { sequence }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["proactiveIntelligence"] });
    }
  });

  const handleExecute = async (sequence) => {
    await executeSequenceMutation.mutateAsync(sequence);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-white/40" />
      </div>
    );
  }

  const { churnRisks = [], upsellOpportunities = [], followUpSequences = [], summary } = data || {};
  const { coaching = [], business_health } = coachingData || {};

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-20">
        
        {/* Header */}
        <div className="mb-10 sm:mb-16 pb-6 sm:pb-8 border-b border-white/[0.05]">
          <h1 className="text-2xl font-light mb-2 tracking-wide">Intelligence</h1>
          <p className="text-xs text-white/40">{summary}</p>
          {business_health && (
            <p className="text-xs text-white/40 mt-2">Health: {business_health}%</p>
          )}
        </div>

        {/* Business Coaching */}
        {coaching.length > 0 && (
          <div className="mb-8 sm:mb-12">
            <p className="text-xs text-white/40 tracking-[0.15em] uppercase mb-4 sm:mb-6">Business Coaching</p>
            <div className="space-y-1">
              {coaching.map((insight, idx) => (
                <div key={idx} className="border border-white/[0.08] p-6">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="text-base font-light mb-1">{insight.insight}</p>
                      <p className="text-xs text-white/40">{insight.category}</p>
                    </div>
                    <span className="text-xs text-white/40">{insight.priority}</span>
                  </div>
                  <div className="border border-white/[0.05] p-4 bg-white/[0.02] mb-3">
                    <p className="text-sm text-white/60 mb-2">{insight.action}</p>
                    {insight.implementation && (
                      <div className="mt-3 space-y-1">
                        {insight.implementation.map((step, i) => (
                          <p key={i} className="text-xs text-white/40">• {step}</p>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="text-xs text-white/40">{insight.data}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Churn Risks */}
        {churnRisks.length > 0 && (
          <div className="mb-12">
            <p className="text-xs text-white/40 tracking-[0.15em] uppercase mb-6">At Risk</p>
            <div className="space-y-1">
              {churnRisks.map((risk, idx) => (
                <div key={idx} className="border border-white/[0.08] p-6">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="text-base font-light mb-1">{risk.client_name}</p>
                      <p className="text-xs text-white/40">{risk.reason}</p>
                    </div>
                    <span className="text-xs text-white/40">{risk.risk_level}</span>
                  </div>
                  <div className="border border-white/[0.05] p-4 bg-white/[0.02] mb-3">
                    <p className="text-sm text-white/60">{risk.suggested_action}</p>
                  </div>
                  <p className="text-xs text-white/40">{risk.days_since_last_visit} days since last visit</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Upsell Opportunities */}
        {upsellOpportunities.length > 0 && (
          <div className="mb-12">
            <p className="text-xs text-white/40 tracking-[0.15em] uppercase mb-6">Upsell</p>
            <div className="space-y-1">
              {upsellOpportunities.map((upsell, idx) => (
                <div key={idx} className="border border-white/[0.08] p-6">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="text-base font-light mb-1">{upsell.client_name}</p>
                      <p className="text-xs text-white/40">{upsell.reason}</p>
                    </div>
                    <span className="text-xs text-white/40">{upsell.suggested_service}</span>
                  </div>
                  <div className="border border-white/[0.05] p-4 bg-white/[0.02]">
                    <p className="text-sm text-white/60">{upsell.message}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Follow-Up Sequences */}
        {followUpSequences.length > 0 && (
          <div className="mb-12">
            <p className="text-xs text-white/40 tracking-[0.15em] uppercase mb-6">Follow-Up Queue</p>
            <div className="space-y-1">
              {followUpSequences.map((seq, idx) => (
                <div key={idx} className="border border-white/[0.08] p-6">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="text-base font-light mb-1">{seq.client_name}</p>
                      <p className="text-xs text-white/40">{seq.sequence_type} • {seq.days_since_trigger} days ago</p>
                    </div>
                    {seq.auto_send ? (
                      <span className="text-xs text-white/60">Auto-send</span>
                    ) : (
                      <button
                        onClick={() => handleExecute(seq)}
                        disabled={executeSequenceMutation.isPending}
                        className="border border-white/[0.15] px-4 py-2 text-xs text-white/90 hover:border-white/40 transition-all disabled:opacity-30"
                      >
                        Send Now
                      </button>
                    )}
                  </div>
                  <div className="border border-white/[0.05] p-4 bg-white/[0.02]">
                    <p className="text-sm text-white/60">{seq.message}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Empty State */}
        {churnRisks.length === 0 && upsellOpportunities.length === 0 && followUpSequences.length === 0 && (
          <div className="border border-white/[0.08] p-12 text-center">
            <p className="text-sm text-white/40">All clients engaged</p>
          </div>
        )}

      </div>
    </div>
  );
}