import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Volume2 } from "lucide-react";

export default function VoiceSettings() {
  const queryClient = useQueryClient();

  const { data: businesses = [], isLoading } = useQuery({
    queryKey: ["business"],
    queryFn: () => base44.entities.Business.list()
  });

  const business = businesses[0];
  const voicePersona = business?.voice_persona || {
    base_style: 'professional',
    empathy_level: 'moderate',
    speaking_rate: 'medium',
    pitch: 'medium',
    enable_emotional_adaptation: true
  };

  const [settings, setSettings] = useState(voicePersona);

  const updateMutation = useMutation({
    mutationFn: async () => {
      await base44.entities.Business.update(business.id, {
        voice_persona: settings
      });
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
          <h1 className="text-2xl tracking-wide mb-2">Voice Persona</h1>
          <p className="text-sm text-white/40">
            Configure LOLA's voice personality and emotional intelligence
          </p>
        </div>

        <div className="space-y-6">
          {/* Base Style */}
          <div className="border border-white/[0.08] bg-white/[0.02] p-6">
            <label className="block text-xs text-white/40 mb-3 tracking-wide uppercase">
              Base Style
            </label>
            <select
              value={settings.base_style}
              onChange={(e) => setSettings({ ...settings, base_style: e.target.value })}
              className="w-full bg-white/5 border border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-white/20"
            >
              <option value="professional">Professional</option>
              <option value="warm">Warm</option>
              <option value="authoritative">Authoritative</option>
              <option value="friendly">Friendly</option>
              <option value="luxury">Luxury</option>
            </select>
            <p className="text-xs text-white/30 mt-2">Overall tone and communication style</p>
          </div>

          {/* Empathy Level */}
          <div className="border border-white/[0.08] bg-white/[0.02] p-6">
            <label className="block text-xs text-white/40 mb-3 tracking-wide uppercase">
              Empathy Level
            </label>
            <select
              value={settings.empathy_level}
              onChange={(e) => setSettings({ ...settings, empathy_level: e.target.value })}
              className="w-full bg-white/5 border border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-white/20"
            >
              <option value="minimal">Minimal</option>
              <option value="moderate">Moderate</option>
              <option value="high">High</option>
            </select>
            <p className="text-xs text-white/30 mt-2">How empathetic LOLA sounds during complaints</p>
          </div>

          {/* Speaking Rate */}
          <div className="border border-white/[0.08] bg-white/[0.02] p-6">
            <label className="block text-xs text-white/40 mb-3 tracking-wide uppercase">
              Speaking Rate
            </label>
            <select
              value={settings.speaking_rate}
              onChange={(e) => setSettings({ ...settings, speaking_rate: e.target.value })}
              className="w-full bg-white/5 border border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-white/20"
            >
              <option value="slow">Slow</option>
              <option value="medium">Medium</option>
              <option value="fast">Fast</option>
            </select>
            <p className="text-xs text-white/30 mt-2">Default pace (adapts based on context)</p>
          </div>

          {/* Pitch */}
          <div className="border border-white/[0.08] bg-white/[0.02] p-6">
            <label className="block text-xs text-white/40 mb-3 tracking-wide uppercase">
              Voice Pitch
            </label>
            <select
              value={settings.pitch}
              onChange={(e) => setSettings({ ...settings, pitch: e.target.value })}
              className="w-full bg-white/5 border border-white/10 px-4 py-3 text-sm focus:outline-none focus:border-white/20"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
            <p className="text-xs text-white/30 mt-2">Voice pitch baseline</p>
          </div>

          {/* Emotional Adaptation */}
          <div className="border border-white/[0.08] bg-white/[0.02] p-6">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enable_emotional_adaptation}
                onChange={(e) => setSettings({ ...settings, enable_emotional_adaptation: e.target.checked })}
                className="w-4 h-4"
              />
              <div>
                <p className="text-sm">Enable Emotional Adaptation</p>
                <p className="text-xs text-white/30 mt-1">
                  Automatically adjust tone, pace, and inflection based on detected client emotions
                </p>
              </div>
            </label>
          </div>

          <button
            onClick={() => updateMutation.mutate()}
            disabled={updateMutation.isPending}
            className="w-full border border-white/[0.08] bg-white/[0.02] px-8 py-4 text-sm tracking-wide hover:bg-white/[0.04] hover:border-white/20 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
          >
            {updateMutation.isPending ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving...
              </span>
            ) : (
              'Save Voice Settings'
            )}
          </button>

          {updateMutation.isSuccess && (
            <p className="text-xs text-white/60 text-center">Voice persona updated successfully</p>
          )}
        </div>

        <div className="mt-8 border border-white/[0.08] bg-white/[0.02] p-6">
          <Volume2 className="w-5 h-5 text-white/40 mb-3" />
          <p className="text-xs text-white/40 leading-relaxed">
            These settings control how LOLA sounds on voice calls. Emotional adaptation enables context-aware adjustments—she'll speak slower and more empathetically during complaints, faster when clients are rushed, and with subtle excitement for VIP bookings.
          </p>
        </div>
      </div>
    </div>
  );
}