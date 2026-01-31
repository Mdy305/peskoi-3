import React from "react";
import { motion } from "framer-motion";
import { CheckCircle2, Circle } from "lucide-react";

export default function SetupProgress({ steps, currentStep }) {
  return (
    <div className="space-y-3">
      {steps.map((step, idx) => {
        const isComplete = step.completed;
        const isCurrent = idx === currentStep;
        
        return (
          <motion.div
            key={step.id}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: idx * 0.1 }}
            className={`flex items-center gap-3 ${isCurrent ? 'text-white' : isComplete ? 'text-white/60' : 'text-white/30'}`}
          >
            {isComplete ? (
              <CheckCircle2 className="w-4 h-4 text-green-400" />
            ) : (
              <Circle className="w-4 h-4" />
            )}
            <span className="text-xs">{step.label}</span>
            {isCurrent && (
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: 40 }}
                className="h-px bg-white/20 ml-auto"
              />
            )}
          </motion.div>
        );
      })}
    </div>
  );
}