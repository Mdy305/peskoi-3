import React, { useState, useRef, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useMutation } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Loader2 } from "lucide-react";

export default function AIAssistant() {
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      content: "Maison Mi Amore, this is Lola. How may I assist you?",
      timestamp: new Date()
    }
  ]);
  const [input, setInput] = useState("");
  const [escalated, setEscalated] = useState(false);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessageMutation = useMutation({
    mutationFn: async (message) => {
      const res = await base44.functions.invoke('lolaChatRouter', {
        message,
        channel: 'website',
        client_id: 'guest',
        metadata: {}
      });
      return res.data;
    },
    onSuccess: (data) => {
      setMessages(prev => [...prev, {
        role: "assistant",
        content: data.response,
        timestamp: new Date()
      }]);

      if (data.requires_human) {
        setEscalated(true);
      }
    },
    onError: () => {
      setMessages(prev => [...prev, {
        role: "assistant",
        content: "I apologize for the delay. Let me connect you with my colleague.",
        timestamp: new Date()
      }]);
      setEscalated(true);
    }
  });

  const handleSend = () => {
    if (!input.trim() || sendMessageMutation.isPending || escalated) return;

    const userMessage = {
      role: "user",
      content: input.trim(),
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMessage]);
    sendMessageMutation.mutate(input.trim());
    setInput("");
  };

  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <div className="max-w-4xl mx-auto w-full flex flex-col h-screen">
        
        {/* Header */}
        <div className="border-b border-white/[0.08] px-4 sm:px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 rounded-full bg-white/60" />
            <div>
              <p className="text-sm tracking-wide">LOLA</p>
              <p className="text-xs text-white/40">Available 24/7</p>
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-6">
          <AnimatePresence initial={false}>
            {messages.map((message, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`max-w-[80%] ${message.role === 'user' ? 'bg-white/10 text-white' : 'bg-white/5 text-white/90'} px-4 py-3`}>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap">
                    {message.content}
                  </p>
                  <p className="text-xs text-white/30 mt-2">
                    {message.timestamp.toLocaleTimeString('en-US', { 
                      hour: 'numeric', 
                      minute: '2-digit' 
                    })}
                  </p>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {sendMessageMutation.isPending && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="flex justify-start"
            >
              <div className="bg-white/5 rounded-2xl px-4 py-3 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-white/40" />
                <p className="text-sm text-white/40">Thinking...</p>
              </div>
            </motion.div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input */}
        {!escalated ? (
          <div className="border-t border-white/[0.08] px-4 sm:px-6 py-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Type your message..."
                disabled={sendMessageMutation.isPending}
                className="flex-1 bg-white/5 border border-white/10 px-4 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/20"
              />
              <button
                onClick={handleSend}
                disabled={!input.trim() || sendMessageMutation.isPending}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                <Send className="w-4 h-4 text-white" />
              </button>
            </div>
          </div>
        ) : (
          <div className="border-t border-white/[0.08] px-4 sm:px-6 py-4 text-center">
            <p className="text-xs text-white/40">Connecting you with a team member...</p>
          </div>
        )}

      </div>
    </div>
  );
}