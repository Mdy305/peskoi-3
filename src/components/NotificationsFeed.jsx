import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, AlertCircle, MessageCircle, Calendar } from "lucide-react";

export default function NotificationsFeed({ events = [], onEventClick }) {
  const getIcon = (type) => {
    switch (type) {
      case 'appointment':
        return Calendar;
      case 'reputation':
        return AlertCircle;
      case 'message':
        return MessageCircle;
      default:
        return CheckCircle2;
    }
  };

  const getIconColor = (event) => {
    if (event.requiresAttention) return 'text-white';
    if (event.type === 'reputation') return 'text-white/60';
    return 'text-white/40';
  };

  if (events.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-xs text-white/20 tracking-[0.15em] uppercase">
          No activity
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <AnimatePresence mode="popLayout">
        {events.map((event, index) => {
          const Icon = getIcon(event.type);
          const iconColor = getIconColor(event);
          
          return (
            <motion.div
              key={event.id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              transition={{ delay: index * 0.05 }}
              onClick={() => onEventClick?.(event)}
              className={`border border-white/[0.08] p-4 hover:border-white/20 transition-all cursor-pointer ${
                event.requiresAttention ? 'bg-white/[0.02]' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${iconColor}`} />
                <div className="flex-1 min-w-0">
                  <p className={`text-sm tracking-wide ${
                    event.requiresAttention ? 'text-white' : 'text-white/80'
                  }`}>
                    {event.text}
                  </p>
                  {event.requiresAttention && (
                    <p className="text-xs text-white/40 mt-1">
                      Requires attention
                    </p>
                  )}
                  <p className="text-[10px] text-white/20 mt-2">
                    {formatTimestamp(event.timestamp)}
                  </p>
                </div>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

function formatTimestamp(timestamp) {
  const now = new Date();
  const then = new Date(timestamp);
  const diffMs = now - then;
  const diffMins = Math.floor(diffMs / 60000);
  
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  
  return then.toLocaleDateString();
}