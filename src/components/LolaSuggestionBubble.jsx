import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Sparkles } from "lucide-react";

export default function LolaSuggestionBubble({ suggestion, onAccept, onDismiss }) {
  if (!suggestion) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -20, scale: 0.95 }}
        className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 max-w-md w-full mx-4"
      >
        <div className="bg-black border border-white/[0.12] p-4 shadow-2xl">
          <div className="flex items-start gap-3">
            <Sparkles className="w-4 h-4 text-white/60 flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-white/60 mb-3">{suggestion.message}</p>
              <div className="flex gap-2">
                <button
                  onClick={onAccept}
                  className="text-xs px-3 py-1.5 bg-white/5 border border-white/10 hover:border-white/20 transition-colors"
                >
                  {suggestion.actionLabel || 'Yes'}
                </button>
                <button
                  onClick={onDismiss}
                  className="text-xs px-3 py-1.5 text-white/40 hover:text-white transition-colors"
                >
                  Not now
                </button>
              </div>
            </div>
            <button
              onClick={onDismiss}
              className="text-white/40 hover:text-white transition-colors flex-shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}