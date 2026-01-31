import React from "react";
import { motion } from "framer-motion";
import { CheckCircle2, Loader2, AlertCircle } from "lucide-react";

export default function ConnectionBadge({ status, platformName, onRetry }) {
  const statusConfig = {
    connected: {
      icon: CheckCircle2,
      color: "text-green-400",
      bgColor: "bg-green-400/10",
      borderColor: "border-green-400/20",
      text: "Synced"
    },
    syncing: {
      icon: Loader2,
      color: "text-white/40",
      bgColor: "bg-white/5",
      borderColor: "border-white/10",
      text: "Syncing..."
    },
    error: {
      icon: AlertCircle,
      color: "text-red-400",
      bgColor: "bg-red-400/10",
      borderColor: "border-red-400/20",
      text: "Error"
    },
    disconnected: {
      icon: AlertCircle,
      color: "text-white/40",
      bgColor: "bg-white/5",
      borderColor: "border-white/10",
      text: "Not Connected"
    }
  };

  const config = statusConfig[status] || statusConfig.disconnected;
  const Icon = config.icon;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      className={`inline-flex items-center gap-2 px-3 py-1.5 border ${config.borderColor} ${config.bgColor}`}
    >
      <Icon 
        className={`w-3 h-3 ${config.color} ${status === 'syncing' ? 'animate-spin' : ''}`} 
      />
      <span className="text-xs text-white/60">
        {platformName || 'Platform'}
      </span>
      <span className={`text-xs ${config.color}`}>
        {config.text}
      </span>
      {status === 'error' && onRetry && (
        <button
          onClick={onRetry}
          className="text-xs text-white/40 hover:text-white underline ml-1"
        >
          Retry
        </button>
      )}
    </motion.div>
  );
}