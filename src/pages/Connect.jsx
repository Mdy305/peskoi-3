import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import { createPageUrl } from "@/utils";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import LolaOrb from "@/components/LolaOrb";
import { Loader2, Check } from "lucide-react";

export default function Connect() {
  const navigate = useNavigate();
  const [selectedPlatform, setSelectedPlatform] = useState(null);

  // Check connection status
  const { data: businesses, isLoading } = useQuery({
    queryKey: ['connectionStatus'],
    queryFn: () => base44.entities.Business.list(),
    retry: false
  });

  const isConnected = businesses && businesses.length > 0;

  useEffect(() => {
    if (isConnected) {
      // Redirect to call center after 2 seconds
      const timer = setTimeout(() => {
        navigate(createPageUrl('CallCenter'));
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isConnected, navigate]);

  const platforms = [
    { name: 'Square', available: true },
    { name: 'Fresha', available: true },
    { name: 'Vagaro', available: true },
    { name: 'Boulevard', available: true },
    { name: 'Mindbody', available: true },
    { name: 'GlossGenius', available: true },
    { name: 'Booker', available: true },
    { name: 'Calendly', available: true },
  ];

  const handlePlatformSelect = (platform) => {
    setSelectedPlatform(platform);
    navigate(createPageUrl('PlatformSettings'));
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-white/40" />
      </div>
    );
  }

  if (isConnected) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="text-center"
        >
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.2, type: "spring" }}
            className="w-16 h-16 mx-auto mb-6 rounded-full bg-white/5 border border-white/10 flex items-center justify-center"
          >
            <Check className="w-8 h-8 text-white/80" />
          </motion.div>
          <p className="text-sm text-white/60">Connected</p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center">
      <div className="w-full max-w-7xl px-6">
        
        {/* Center Stage */}
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8 }}
          className="text-center"
        >
          
          {/* LOLA Orb */}
          <LolaOrb 
            hasNotifications={false}
            isListening={true}
            onClick={() => {}}
            suggestion={null}
          />

          {/* Platform Selection */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5, duration: 0.6 }}
            className="w-full max-w-sm mx-auto mt-8"
          >
            <p className="text-xs text-white/40 tracking-[0.15em] uppercase mb-6 text-center">
              Select A Platform
            </p>
            
            <button
              onClick={() => selectedPlatform && handlePlatformSelect(selectedPlatform)}
              disabled={!selectedPlatform}
              className="w-full border border-white/[0.15] px-6 py-4 text-base text-white/90 hover:border-white/40 transition-all duration-300 disabled:opacity-30 disabled:cursor-not-allowed mb-4"
            >
              Connect
            </button>

            <select
              value={selectedPlatform || ''}
              onChange={(e) => setSelectedPlatform(e.target.value)}
              className="w-full bg-black border border-white/[0.15] px-6 py-4 text-base text-white/90 focus:outline-none focus:border-white/40 transition-all duration-300 appearance-none cursor-pointer"
              style={{
                backgroundImage: `url("data:image/svg+xml,%3Csvg width='12' height='8' viewBox='0 0 12 8' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1.5L6 6.5L11 1.5' stroke='rgba(255,255,255,0.4)' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 1.5rem center',
                paddingRight: '3rem'
              }}
            >
              <option value="" disabled className="bg-black text-white/60">
                Choose Platform
              </option>
              {platforms.map((platform) => (
                <option 
                  key={platform.name} 
                  value={platform.name}
                  disabled={!platform.available}
                  className="bg-black text-white/90 py-2"
                >
                  {platform.name}
                </option>
              ))}
            </select>
          </motion.div>

        </motion.div>

      </div>
    </div>
  );
}