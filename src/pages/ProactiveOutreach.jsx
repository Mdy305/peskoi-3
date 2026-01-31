import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Send, TrendingUp } from "lucide-react";

export default function ProactiveOutreach() {
  const [selectedClients, setSelectedClients] = useState([]);
  const queryClient = useQueryClient();

  const { data: opportunities = [], isLoading } = useQuery({
    queryKey: ["proactiveOpportunities"],
    queryFn: async () => {
      const res = await base44.functions.invoke('lolaProactiveOutreach', {});
      return res.data?.opportunities || [];
    },
    refetchInterval: 300000 // 5 minutes
  });

  const executeMutation = useMutation({
    mutationFn: async (opportunity) => {
      const res = await base44.functions.invoke('lolaExecuteOutreach', {
        client_id: opportunity.client_id,
        message: opportunity.message,
        channel: 'sms'
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["proactiveOpportunities"] });
    }
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-white/40" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-4xl mx-auto px-4 py-16">
        <div className="mb-8">
          <h1 className="text-2xl tracking-wide mb-2">Proactive Outreach</h1>
          <p className="text-sm text-white/40">
            LOLA-identified opportunities for re-engagement
          </p>
        </div>

        {opportunities.length === 0 ? (
          <div className="border border-white/[0.08] bg-white/[0.02] p-12 text-center">
            <TrendingUp className="w-8 h-8 text-white/20 mx-auto mb-4" />
            <p className="text-sm text-white/40">No outreach opportunities identified</p>
          </div>
        ) : (
          <div className="space-y-4">
            {opportunities.map((opp, idx) => (
              <div key={idx} className="border border-white/[0.08] bg-white/[0.02] p-6">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <p className="text-sm font-medium mb-1">
                      {opp.client_name || opp.client_id}
                    </p>
                    <p className="text-xs text-white/40">
                      {opp.trigger.replace(/_/g, ' ')} • {opp.days_since} days ago
                    </p>
                  </div>
                  <span className={`text-xs px-2 py-1 ${
                    opp.priority === 'high' 
                      ? 'bg-white/10 text-white' 
                      : 'bg-white/5 text-white/60'
                  }`}>
                    {opp.priority}
                  </span>
                </div>

                <p className="text-sm text-white/60 mb-4 leading-relaxed">
                  {opp.message}
                </p>

                <button
                  onClick={() => executeMutation.mutate(opp)}
                  disabled={executeMutation.isPending}
                  className="text-xs border border-white/10 px-4 py-2 hover:bg-white/5 disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
                >
                  <Send className="w-3 h-3" />
                  {executeMutation.isPending ? 'Sending...' : 'Send Outreach'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}