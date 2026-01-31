import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ChevronDown, Check } from "lucide-react";

export default function PlatformDropdown({ platforms, onSelect, disabled }) {
  const [isOpen, setIsOpen] = useState(true);
  const [selected, setSelected] = useState(null);

  const handleSelect = (platform) => {
    if (!platform.available) return;
    setSelected(platform);
    onSelect(platform.id);
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="relative w-full"
    >
      {/* Trigger Button */}
      <motion.button
        onClick={() => setIsOpen(!isOpen)}
        disabled={disabled}
        whileHover={{ scale: disabled ? 1 : 1.01 }}
        whileTap={{ scale: disabled ? 1 : 0.99 }}
        className="w-full border border-white/[0.08] bg-black/40 backdrop-blur-sm px-6 py-4 text-left transition-all duration-300 hover:border-white/20 disabled:opacity-50"
      >
        <div className="flex items-center justify-between">
          <span className="text-sm text-white tracking-wide">
            {selected ? selected.name : 'Select Platform'}
          </span>
          <motion.div
            animate={{ rotate: isOpen ? 180 : 0 }}
            transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
          >
            <ChevronDown className="w-4 h-4 text-white/40" />
          </motion.div>
        </div>
      </motion.button>

      {/* Dropdown Menu */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
            className="absolute top-full mt-2 w-full border border-white/[0.08] bg-black/95 backdrop-blur-xl overflow-hidden z-50"
          >
            <div className="py-2">
              {platforms.map((platform, idx) => (
                <motion.button
                  key={platform.id}
                  onClick={() => handleSelect(platform)}
                  disabled={!platform.available}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ 
                    delay: idx * 0.03,
                    duration: 0.2,
                    ease: [0.4, 0, 0.2, 1]
                  }}
                  whileHover={platform.available ? { 
                    backgroundColor: 'rgba(255, 255, 255, 0.05)' 
                  } : {}}
                  className={`w-full px-6 py-3 text-left transition-all duration-200 ${
                    platform.available 
                      ? 'cursor-pointer' 
                      : 'cursor-not-allowed opacity-40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm text-white tracking-wide block">
                        {platform.name}
                      </span>
                      {!platform.available && (
                        <span className="text-xs text-white/30 mt-0.5 block">
                          Coming Soon
                        </span>
                      )}
                    </div>
                    {selected?.id === platform.id && (
                      <motion.div
                        initial={{ scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
                      >
                        <Check className="w-4 h-4 text-white" />
                      </motion.div>
                    )}
                  </div>
                </motion.button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Backdrop */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setIsOpen(false)}
            className="fixed inset-0 z-40"
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}