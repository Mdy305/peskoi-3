import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import LolaVoiceModal from "@/components/LolaVoiceModal";

export default function LolaFloating() {
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);

  return (
    <>
      {/* Floating LOLA - Top Right */}
      <motion.div
        initial={{ opacity: 0, scale: 0 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.3, type: "spring" }}
        className="fixed top-6 right-6 z-50"
      >
        <motion.button
          onClick={() => setIsVoiceModalOpen(true)}
          className="w-12 h-12 rounded-full bg-white/5 border border-white/20 backdrop-blur-sm relative overflow-hidden cursor-pointer hover:scale-105 transition-transform"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
        >
          {/* Inner glow */}
          <motion.div
            className="absolute inset-0 bg-gradient-radial from-[#f8d6dc]/30 via-white/10 to-transparent"
            animate={{
              opacity: isListening ? [0.4, 0.8, 0.4] : [0.2, 0.4, 0.2],
              scale: isListening ? [1, 1.2, 1] : [1, 1.1, 1]
            }}
            transition={{
              duration: 1.5,
              repeat: Infinity,
              ease: "easeInOut"
            }}
          />

          {/* Atom rings */}
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100">
            <motion.ellipse
              cx="50"
              cy="50"
              rx="38"
              ry="16"
              fill="none"
              stroke="#f8d6dc"
              strokeWidth="0.5"
              opacity="0.4"
              animate={{ rotate: 360 }}
              transition={{
                duration: 6,
                repeat: Infinity,
                ease: "linear"
              }}
            />
            <motion.ellipse
              cx="50"
              cy="50"
              rx="38"
              ry="16"
              fill="none"
              stroke="#f8d6dc"
              strokeWidth="0.5"
              opacity="0.4"
              style={{ transformOrigin: "50% 50%" }}
              animate={{ rotate: -360 }}
              transition={{
                duration: 4.5,
                repeat: Infinity,
                ease: "linear"
              }}
              transform="rotate(60)"
            />
            <motion.circle
              cx="50"
              cy="50"
              r="3"
              fill="#f8d6dc"
              opacity="0.8"
              animate={{
                scale: [1, 1.2, 1],
                opacity: [0.6, 0.8, 0.6]
              }}
              transition={{
                duration: 1,
                repeat: Infinity,
                ease: "easeInOut"
              }}
            />
          </svg>
        </motion.button>
      </motion.div>

      {/* Voice Modal */}
      <LolaVoiceModal 
        isOpen={isVoiceModalOpen}
        onClose={() => setIsVoiceModalOpen(false)}
      />
    </>
  );
}