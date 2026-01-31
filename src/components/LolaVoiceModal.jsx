import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Mic, MicOff, Send, Sparkles } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";

export default function LolaVoiceModal({ isOpen, onClose }) {
  const [mode, setMode] = useState('idle'); // idle, listening, processing, responding
  const [transcript, setTranscript] = useState('');
  const [textInput, setTextInput] = useState('');
  const [response, setResponse] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [action, setAction] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) {
      setMode('idle');
      setTranscript('');
      setTextInput('');
      setResponse('');
      setSuggestions([]);
      setAction(null);
    } else {
      // Show initial greeting if not connected
      showInitialGreeting();
    }
  }, [isOpen]);

  const showInitialGreeting = async () => {
    try {
      const res = await base44.functions.invoke('lolaConversation', { message: '' });
      if (res.data.reply) {
        setResponse(res.data.reply);
        setSuggestions(res.data.suggestions || []);
      }
    } catch (error) {
      console.error('Initial greeting error:', error);
    }
  };

  const sendMessage = async (msg) => {
    const message = msg || textInput || transcript;
    if (!message.trim()) return;

    setMode('processing');
    setResponse('');
    setSuggestions([]);
    
    try {
      const res = await base44.functions.invoke('lolaConversation', { 
        message,
        context: {}
      });

      setMode('responding');
      setResponse(res.data.reply);
      setSuggestions(res.data.suggestions || []);
      setAction(res.data.action);
      
      // Handle navigation actions
      if (res.data.nextStep) {
        setTimeout(() => {
          navigate(res.data.nextStep);
          onClose();
        }, 2000);
      }

      // Speak response if Web Speech API available
      if ('speechSynthesis' in window && msg) {
        const utterance = new SpeechSynthesisUtterance(res.data.reply);
        utterance.rate = 1.1;
        utterance.pitch = 1.1;
        window.speechSynthesis.speak(utterance);
      }

    } catch (error) {
      console.error('Message error:', error);
      setResponse("Oops! Something went wrong. Try again?");
      setMode('responding');
    } finally {
      setTextInput('');
      setTranscript('');
    }
  };

  const startListening = () => {
    setMode('listening');
    setTranscript('');
    setResponse('');
    
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      const recognition = new SpeechRecognition();
      
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      
      recognition.onresult = (event) => {
        const text = event.results[0][0].transcript;
        setTranscript(text);
        setMode('idle');
        sendMessage(text);
      };
      
      recognition.onerror = () => {
        setMode('idle');
        setResponse("Sorry, I didn't catch that. Try typing instead?");
      };
      
      recognition.start();
    } else {
      setMode('idle');
      setResponse("Voice not supported on this browser. Type your message below!");
    }
  };

  const stopListening = () => {
    setMode('idle');
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/80 backdrop-blur-md z-50"
          />

          {/* Modal */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-6 pointer-events-none"
          >
            <div className="max-w-2xl w-full bg-black border border-white/[0.08] p-8 pointer-events-auto">
              {/* Header */}
              <div className="flex items-center justify-between mb-8">
                <h2 className="text-xl font-light tracking-[0.2em]">LOLA</h2>
                <button
                  onClick={onClose}
                  className="text-white/40 hover:text-white transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Voice visualizer */}
              <div className="flex items-center justify-center py-8">
                <motion.button
                  onClick={mode === 'listening' ? stopListening : startListening}
                  disabled={mode === 'processing'}
                  className="w-32 h-32 rounded-full border border-white/10 bg-white/5 flex items-center justify-center hover:border-white/20 transition-all disabled:opacity-50"
                  whileHover={{ scale: mode !== 'processing' ? 1.05 : 1 }}
                  whileTap={{ scale: mode !== 'processing' ? 0.95 : 1 }}
                  animate={{
                    borderColor: mode === 'listening' ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.1)',
                    scale: mode === 'processing' ? [1, 1.05, 1] : 1
                  }}
                  transition={{
                    scale: mode === 'processing' ? { duration: 1, repeat: Infinity } : {}
                  }}
                >
                  {mode === 'listening' ? (
                    <MicOff className="w-12 h-12 text-white/60" />
                  ) : mode === 'processing' ? (
                    <Sparkles className="w-12 h-12 text-white/60 animate-pulse" />
                  ) : (
                    <Mic className="w-12 h-12 text-white/40" />
                  )}
                </motion.button>
              </div>

              {/* Status */}
              <p className="text-center text-xs text-white/40 tracking-[0.15em] uppercase mb-6">
                {mode === 'listening' ? 'Listening...' : mode === 'processing' ? 'Thinking...' : 'Tap to speak or type below'}
              </p>

              {/* Response */}
              {response && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-6 p-4 bg-white/[0.02] border border-white/[0.08]"
                >
                  <p className="text-xs text-white/40 mb-2 tracking-[0.15em] uppercase flex items-center gap-2">
                    <Sparkles className="w-3 h-3" />
                    LOLA:
                  </p>
                  <p className="text-sm text-white/80 leading-relaxed">{response}</p>
                </motion.div>
              )}

              {/* Suggestions */}
              {suggestions.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-6 flex flex-wrap gap-2"
                >
                  {suggestions.map((suggestion, idx) => (
                    <button
                      key={idx}
                      onClick={() => sendMessage(suggestion)}
                      className="px-3 py-1.5 text-xs border border-white/10 hover:border-white/20 transition-colors"
                    >
                      {suggestion}
                    </button>
                  ))}
                </motion.div>
              )}

              {/* Text input */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && sendMessage()}
                  placeholder="Or type your message..."
                  disabled={mode === 'processing'}
                  className="flex-1 bg-white/[0.02] border border-white/[0.08] px-4 py-3 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/20 disabled:opacity-50"
                />
                <button
                  onClick={() => sendMessage()}
                  disabled={mode === 'processing' || !textInput.trim()}
                  className="px-4 py-3 border border-white/[0.08] hover:border-white/20 transition-colors disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}