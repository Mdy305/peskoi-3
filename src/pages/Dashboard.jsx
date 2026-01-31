import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import { createPageUrl } from "@/utils";
import { Link, useNavigate } from "react-router-dom";
import BrainInsightCard from "@/components/brain/BrainInsightCard";
import LolaOrb from "@/components/LolaOrb";
import NotificationsFeed from "@/components/NotificationsFeed";
import LolaVoiceModal from "@/components/LolaVoiceModal";
import ConnectionBadge from "@/components/ConnectionBadge";
import LolaSuggestionBubble from "@/components/LolaSuggestionBubble";
import PlatformDropdown from "@/components/PlatformDropdown";
import { Calendar, Users, DollarSign, TrendingUp, AlertCircle, Loader2 } from "lucide-react";
import { usePlatform } from "@/components/providers/PlatformProvider";
import BusinessProfileModal from "@/components/BusinessProfileModal";

export default function Dashboard() {
  const [realEvents, setRealEvents] = useState([]);
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [currentSuggestion, setCurrentSuggestion] = useState(null);
  const [showCelebration, setShowCelebration] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const platform = usePlatform();
  const navigate = useNavigate();

  // Platform selection handler
  const handlePlatformSelect = async (platformId) => {
    if (platformId === 'square') {
      try {
        const res = await base44.functions.invoke('squareOAuthInit', {});
        if (res.data?.authorization_url) {
          window.location.href = res.data.authorization_url;
        }
      } catch (error) {
        console.error('OAuth init failed:', error);
      }
    }
  };

  const handleSuggestionAccept = () => {
    if (currentSuggestion?.action === 'check_retention') {
      navigate(createPageUrl('RetentionEngine'));
    }
    setCurrentSuggestion(null);
  };

  const handleSuggestionDismiss = () => {
    setCurrentSuggestion(null);
  };

  // Fetch real platform metrics - platform-agnostic
  const { data: metricsData, isLoading: metricsLoading } = useQuery({
    queryKey: ["platformMetrics"],
    queryFn: async () => {
      const res = await base44.functions.invoke('universalGetMetrics', {});
      return res.data;
    },
    enabled: platform.connected,
    refetchInterval: 120000,
    retry: false,
    staleTime: 60000
  });

  // Fetch appointments
  const { data: appointments = [], isLoading: appointmentsLoading } = useQuery({
    queryKey: ["appointments"],
    queryFn: () => base44.entities.Appointment.list("-created_date"),
    enabled: platform.connected,
    retry: false
  });

  // Fetch reputation events
  const { data: reputationEvents = [], isLoading: reputationLoading } = useQuery({
    queryKey: ["reputationEvents"],
    queryFn: () => base44.entities.ReputationEvent.list("-created_date"),
    enabled: platform.connected,
    retry: false
  });

  // Fetch Brain insights
  const { data: brainData } = useQuery({
    queryKey: ["brainInsights"],
    queryFn: async () => {
      const res = await base44.functions.invoke('brainOrchestrator', {});
      return res.data;
    },
    enabled: platform.connected,
    refetchInterval: 60000,
    retry: false
  });

  // Fetch proactive intelligence
  const { data: proactiveData } = useQuery({
    queryKey: ["proactiveIntelligence"],
    queryFn: async () => {
      const res = await base44.functions.invoke('lolaProactiveIntelligence', {});
      return res.data;
    },
    enabled: platform.connected,
    refetchInterval: 300000, // 5 minutes
    retry: false
  });

  // Fetch business profile
  const { data: businesses = [] } = useQuery({
    queryKey: ["business"],
    queryFn: () => base44.entities.Business.list(),
    enabled: platform.connected,
    retry: false
  });

  // Context-aware suggestions from Lola
  useEffect(() => {
    if (platform.connected && metricsData && !currentSuggestion) {
      const metrics = metricsData || null;
      const hasNoUpcoming = metrics && metrics.upcomingBookings === 0;
      const hasNoToday = metrics && metrics.todayBookings === 0;
      
      if (hasNoUpcoming && hasNoToday) {
        setCurrentSuggestion({
          message: "Your calendar's pretty open! Want me to help you reach out to some clients who might be due for a visit?",
          actionLabel: "Show me",
          action: 'check_retention'
        });
      }
    }
  }, [platform.connected, metricsData, currentSuggestion]);

  // Celebration when connection completes
  useEffect(() => {
    if (platform.connected && !showCelebration) {
      const hasSeenCelebration = sessionStorage.getItem('peskoi_celebration_shown');
      if (!hasSeenCelebration) {
        setShowCelebration(true);
        sessionStorage.setItem('peskoi_celebration_shown', 'true');
        setTimeout(() => setShowCelebration(false), 3000);
      }
    }
  }, [platform.connected, showCelebration]);

  // Check business profile completion
  useEffect(() => {
    if (platform.connected && businesses.length > 0) {
      const business = businesses[0];
      const isIncomplete = !business.phone || !business.address || !business.website_url;
      
      const hasSeenProfilePrompt = sessionStorage.getItem('peskoi_profile_prompted');
      if (isIncomplete && !hasSeenProfilePrompt) {
        setTimeout(() => {
          setShowProfileModal(true);
          sessionStorage.setItem('peskoi_profile_prompted', 'true');
        }, 2000);
      }
    }
  }, [platform.connected, businesses]);

  useEffect(() => {
    // CRITICAL: Only show real events from connected platform - never simulate
    if (!platform.connected) {
      setRealEvents([]);
      return;
    }

    // Filter out any simulated/guest/system interactions - real data only
    const appointmentEvents = (appointments || [])
      .filter(apt => 
        apt.client_name && 
        apt.client_name !== 'GUEST_INTERACTION' && 
        apt.client_name !== 'SYSTEM' &&
        apt.client_name !== 'TEST'
      )
      .map(apt => ({
        id: apt.id,
        type: 'appointment',
        text: getEventText(apt),
        timestamp: new Date(apt.created_date),
        data: apt
      }));

    const reputationEventsList = (reputationEvents || []).map(event => ({
      id: event.id,
      type: 'reputation',
      text: getReputationText(event),
      timestamp: new Date(event.created_date),
      requiresAttention: event.requires_attention,
      data: event
    }));

    const allEvents = [...appointmentEvents, ...reputationEventsList]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 20);

    setRealEvents(prev => {
      if (JSON.stringify(prev) === JSON.stringify(allEvents)) {
        return prev;
        }
        return allEvents;
        });
        }, [appointments, reputationEvents, platform.connected]);

  const getEventText = (apt) => {
    // Real appointment status only
    if (apt.status === 'cancelled') {
      return `${apt.client_name} cancelled appointment`;
    }
    if (apt.status === 'completed') {
      return `${apt.client_name} completed appointment`;
    }
    if (apt.status === 'confirmed') {
      return `${apt.client_name} confirmed for ${apt.services?.join(', ')}`;
    }
    return `${apt.client_name} booked ${apt.services?.join(', ')}`;
  };

  const getReputationText = (event) => {
    if (event.sentiment === 'negative') {
      return `Negative review detected — ${event.rating}★`;
    }
    if (event.sentiment === 'positive' && event.rating >= 4) {
      return `Positive review received — ${event.rating}★`;
    }
    return `Review received — ${event.rating}★`;
  };

  // CRITICAL: Never show fake metrics - only real platform data or nothing
  const metrics = metricsData || null;

  // Loading state
  if (platform.loading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-white/40" />
      </div>
    );
  }

  // When not connected, show minimal connection flow
  if (!platform.connected) {
    const platforms = [
      { id: 'square', name: 'Square', available: true },
      { id: 'fresha', name: 'Fresha', available: false },
      { id: 'vagaro', name: 'Vagaro', available: false },
      { id: 'mindbody', name: 'Mindbody', available: false },
      { id: 'booker', name: 'Booker', available: false },
      { id: 'calendly', name: 'Calendly', available: false },
      { id: 'wix', name: 'Wix', available: false },
      { id: 'boulevard', name: 'Boulevard', available: false },
      { id: 'glossgenius', name: 'GlossGenius', available: false },
    ];

    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center px-4">
        <div className="text-center w-full max-w-sm">
          <LolaOrb 
            hasNotifications={false}
            isListening={isVoiceModalOpen}
            onClick={() => setIsVoiceModalOpen(true)}
            suggestion={null}
            dominant={true}
          />
          <div className="mt-12">
            {!showDropdown ? (
              <button
                onClick={() => setShowDropdown(true)}
                className="w-full border border-white/[0.08] bg-white/[0.02] px-8 py-4 text-sm tracking-wide hover:bg-white/[0.04] hover:border-white/20 active:bg-white/[0.06] transition-all duration-200 hover:scale-[1.01] active:scale-[0.99]"
              >
                Connect Platform
              </button>
            ) : (
              <PlatformDropdown 
                platforms={platforms}
                onSelect={handlePlatformSelect}
              />
            )}
          </div>
        </div>
        <LolaVoiceModal 
          isOpen={isVoiceModalOpen}
          onClose={() => setIsVoiceModalOpen(false)}
        />
      </div>
    );
  }



  const hasNotifications = realEvents.length > 0;
  const requiresAttention = realEvents.some(e => e.requiresAttention);

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center px-4">
      <div className="relative">
        <LolaOrb 
          hasNotifications={hasNotifications}
          isListening={isVoiceModalOpen}
          onClick={() => setIsVoiceModalOpen(true)}
          suggestion={requiresAttention ? "New activity" : showCelebration ? "All set ✨" : null}
          dominant={true}
        />

        {metrics && (
          <div className="absolute top-full mt-8 left-1/2 -translate-x-1/2 text-center space-y-1">
            <p className="text-xs text-white/20">Today: {metrics.todayBookings}</p>
            <p className="text-xs text-white/20">Upcoming: {metrics.upcomingBookings}</p>
          </div>
        )}
      </div>

      <LolaVoiceModal 
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
      />

      <LolaSuggestionBubble
        suggestion={currentSuggestion}
        onAccept={handleSuggestionAccept}
        onDismiss={handleSuggestionDismiss}
      />

      {showProfileModal && businesses.length > 0 && (
        <BusinessProfileModal
          business={businesses[0]}
          onClose={() => setShowProfileModal(false)}
        />
      )}
    </div>
  );
}