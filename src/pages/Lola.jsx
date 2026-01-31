import React, { useState } from "react";
import { motion } from "framer-motion";
import LolaOrb from "@/components/LolaOrb";
import LolaVoiceModal from "@/components/LolaVoiceModal";

export default function Lola() {
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(true);

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.8 }}
        className="text-center"
      >
        
        {/* LOLA Orb - Always listening */}
        <LolaOrb 
          hasNotifications={false}
          isListening={true}
          onClick={() => setIsVoiceModalOpen(true)}
          suggestion={null}
        />

        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="mt-8 text-sm text-white/60 max-w-md mx-auto"
        >
          Lola is live
        </motion.p>

      </motion.div>

      {/* Voice Modal - Auto-open on mount */}
      <LolaVoiceModal 
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
      />
    </div>
  );
}