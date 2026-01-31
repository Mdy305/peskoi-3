import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";

export default function LolaOrb({ 
  hasNotifications = false, 
  isListening = false,
  onClick,
  suggestion = null,
  dominant = false
}) {
  const [pulseIntensity, setPulseIntensity] = useState(1);
  const [breathe, setBreathe] = useState(true);

  useEffect(() => {
    // Constant breathing animation
    const breatheInterval = setInterval(() => {
      setBreathe(prev => !prev);
    }, 3000);

    return () => clearInterval(breatheInterval);
  }, []);

  useEffect(() => {
    // Pulse when there are notifications or celebrating
    const shouldPulse = hasNotifications || suggestion?.includes('Connected');
    
    if (shouldPulse) {
      const interval = setInterval(() => {
        setPulseIntensity(prev => prev === 1 ? 1.3 : 1);
      }, 1000);
      return () => clearInterval(interval);
    } else {
      setPulseIntensity(1);
    }
  }, [hasNotifications, suggestion]);

  return (
    <div 
      className={`flex flex-col items-center justify-center ${dominant ? 'py-0' : 'py-12'} cursor-pointer`}
      onClick={onClick}
    >
      {/* Outer resonance rings */}
      <motion.div
        className="relative"
        animate={{
          scale: isListening ? [1, 1.15, 1] : breathe ? [1, 1.05, 1] : 1,
        }}
        transition={{
          duration: isListening ? 0.6 : 3,
          repeat: Infinity,
          ease: "easeInOut"
        }}
      >
        {/* Resonance ring 1 */}
        <motion.div
          className="absolute inset-0 rounded-full border border-white/[0.05]"
          animate={{
            scale: [1, 1.4, 1],
            opacity: [0.2, 0, 0.2]
          }}
          transition={{
            duration: 4,
            repeat: Infinity,
            ease: "easeOut"
          }}
          style={{ width: '200%', height: '200%', left: '-50%', top: '-50%' }}
        />
        
        {/* Resonance ring 2 */}
        <motion.div
          className="absolute inset-0 rounded-full border border-white/[0.05]"
          animate={{
            scale: [1, 1.6, 1],
            opacity: [0.15, 0, 0.15]
          }}
          transition={{
            duration: 5,
            repeat: Infinity,
            ease: "easeOut",
            delay: 1
          }}
          style={{ width: '200%', height: '200%', left: '-50%', top: '-50%' }}
        />

        {/* Main orb */}
        <motion.div
          className={`${dominant ? 'w-64 h-64' : 'w-32 h-32'} rounded-full bg-white/5 border border-white/20 backdrop-blur-sm relative overflow-hidden shadow-2xl`}
          whileHover={{ scale: 1.05, borderColor: 'rgba(255,255,255,0.3)' }}
          whileTap={{ scale: 0.95 }}
          animate={{
            boxShadow: isListening 
              ? ['0 0 20px rgba(255,255,255,0.2)', '0 0 40px rgba(255,255,255,0.4)', '0 0 20px rgba(255,255,255,0.2)']
              : ['0 0 10px rgba(255,255,255,0.1)', '0 0 20px rgba(255,255,255,0.15)', '0 0 10px rgba(255,255,255,0.1)']
          }}
          transition={{
            duration: 2,
            repeat: Infinity,
            ease: "easeInOut"
          }}
        >
          {/* Inner glow - more alive */}
          <motion.div
            className="absolute inset-0 bg-gradient-radial from-white/30 via-white/10 to-transparent"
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

          {/* Atom rings - faster, more alive */}
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 100 100">
            {/* Orbital ring 1 */}
            <motion.ellipse
              cx="50"
              cy="50"
              rx="38"
              ry="16"
              fill="none"
              stroke="white"
              strokeWidth="0.5"
              opacity="0.4"
              animate={{ rotate: 360 }}
              transition={{
                duration: isListening ? 4 : 6,
                repeat: Infinity,
                ease: "linear"
              }}
            />
            {/* Orbital ring 2 */}
            <motion.ellipse
              cx="50"
              cy="50"
              rx="38"
              ry="16"
              fill="none"
              stroke="white"
              strokeWidth="0.5"
              opacity="0.4"
              style={{ transformOrigin: "50% 50%" }}
              animate={{ rotate: -360 }}
              transition={{
                duration: isListening ? 3 : 4.5,
                repeat: Infinity,
                ease: "linear"
              }}
              transform="rotate(60)"
            />
            {/* Orbital ring 3 */}
            <motion.ellipse
              cx="50"
              cy="50"
              rx="38"
              ry="16"
              fill="none"
              stroke="white"
              strokeWidth="0.5"
              opacity="0.4"
              style={{ transformOrigin: "50% 50%" }}
              animate={{ rotate: 360 }}
              transition={{
                duration: isListening ? 5 : 7,
                repeat: Infinity,
                ease: "linear"
              }}
              transform="rotate(120)"
            />
            {/* Energy particles */}
            {[0, 60, 120, 180, 240, 300].map((angle, i) => (
              <motion.circle
                key={angle}
                cx="50"
                cy="50"
                r="1"
                fill="white"
                opacity="0.6"
                animate={{
                  x: [Math.cos(angle * Math.PI / 180) * 38, Math.cos((angle + 180) * Math.PI / 180) * 38],
                  y: [Math.sin(angle * Math.PI / 180) * 16, Math.sin((angle + 180) * Math.PI / 180) * 16],
                  opacity: [0.3, 0.7, 0.3]
                }}
                transition={{
                  duration: 3,
                  repeat: Infinity,
                  ease: "linear",
                  delay: i * 0.5
                }}
              />
            ))}
            {/* Center nucleus - pulsing */}
            <motion.circle
              cx="50"
              cy="50"
              r="4"
              fill="white"
              opacity="0.8"
              animate={{
                scale: isListening ? [1, 1.4, 1] : [1, 1.2, 1],
                opacity: isListening ? [0.8, 1, 0.8] : [0.6, 0.8, 0.6]
              }}
              transition={{
                duration: 1,
                repeat: Infinity,
                ease: "easeInOut"
              }}
            />
          </svg>
        </motion.div>
      </motion.div>

      {/* Status text - more personality */}
      <motion.p
        className="mt-6 text-xs text-white/40 tracking-[0.15em] uppercase"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.5 }}
      >
        {isListening ? "I'm listening..." : hasNotifications ? '✨ New activity' : 'LOLA'}
      </motion.p>

      {/* Suggestion bubble */}
      {suggestion && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 px-4 py-2 bg-white/5 border border-white/10 rounded-lg max-w-xs"
        >
          <p className="text-xs text-white/60 text-center">{suggestion}</p>
        </motion.div>
      )}

      {/* Tap hint - more inviting */}
      {!isListening && !suggestion && (
        <motion.p
          className="mt-2 text-[10px] text-white/20 tracking-wide"
          animate={{ opacity: [0.3, 0.6, 0.3] }}
          transition={{ duration: 2.5, repeat: Infinity }}
        >
          tap to talk
        </motion.p>
      )}
    </div>
  );
}