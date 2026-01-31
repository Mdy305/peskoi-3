import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Phone, Loader2, CheckCircle2 } from "lucide-react";

export default function PhoneSetup() {
  const [areaCode, setAreaCode] = useState("");
  const queryClient = useQueryClient();

  const { data: businesses = [], isLoading } = useQuery({
    queryKey: ["business"],
    queryFn: () => base44.entities.Business.list()
  });

  const business = businesses[0];

  const provisionMutation = useMutation({
    mutationFn: async () => {
      const res = await base44.functions.invoke('twilioProvisionNumber', {
        business_id: business.id,
        area_code: areaCode || null
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["business"] });
    }
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-white/40" />
      </div>
    );
  }

  if (!business) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center px-4">
        <p className="text-white/40 text-sm">Please configure your business first</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className="mb-8">
          <h1 className="text-2xl tracking-wide mb-2">Phone Setup</h1>
          <p className="text-sm text-white/40">
            Configure LOLA to answer calls for {business.business_name}
          </p>
        </div>

        {business.twilio_phone_number ? (
          <div className="border border-white/[0.08] bg-white/[0.02] p-8">
            <div className="flex items-center gap-3 mb-4">
              <CheckCircle2 className="w-5 h-5 text-white/60" />
              <p className="text-sm">Phone number configured</p>
            </div>
            <div className="text-3xl font-light tracking-wide mb-6">
              {business.twilio_phone_number}
            </div>
            <p className="text-xs text-white/40 leading-relaxed">
              LOLA is now answering calls on this number. All inbound calls will be handled by the AI concierge with your business context, services, and availability.
            </p>
          </div>
        ) : (
          <div className="border border-white/[0.08] bg-white/[0.02] p-8">
            <div className="mb-6">
              <Phone className="w-8 h-8 text-white/40 mb-4" />
              <p className="text-sm text-white/60 leading-relaxed">
                Get a dedicated phone number for LOLA to answer calls 24/7. She'll handle bookings, questions, and scheduling automatically.
              </p>
            </div>

            <div className="mb-6">
              <label className="block text-xs text-white/40 mb-2 tracking-wide uppercase">
                Preferred Area Code (Optional)
              </label>
              <input
                type="text"
                value={areaCode}
                onChange={(e) => setAreaCode(e.target.value)}
                placeholder="415"
                maxLength={3}
                className="w-full bg-white/5 border border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-white/20"
                disabled={provisionMutation.isPending}
              />
              <p className="text-xs text-white/30 mt-2">
                Leave blank for any available number in your region
              </p>
            </div>

            <button
              onClick={() => provisionMutation.mutate()}
              disabled={provisionMutation.isPending}
              className="w-full border border-white/[0.08] bg-white/[0.02] px-8 py-4 text-sm tracking-wide hover:bg-white/[0.04] hover:border-white/20 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
            >
              {provisionMutation.isPending ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Provisioning...
                </span>
              ) : (
                'Provision Phone Number'
              )}
            </button>

            {provisionMutation.isError && (
              <p className="text-xs text-red-400 mt-4">
                {provisionMutation.error?.message || 'Failed to provision number'}
              </p>
            )}
          </div>
        )}

        <div className="mt-8 border border-white/[0.08] bg-white/[0.02] p-6">
          <p className="text-xs text-white/40 leading-relaxed">
            <span className="text-white/60 font-medium">How it works:</span> When a client calls, LOLA answers with your business name, understands their request, checks real-time availability, and books appointments directly in Square. No human intervention needed.
          </p>
        </div>
      </div>
    </div>
  );
}