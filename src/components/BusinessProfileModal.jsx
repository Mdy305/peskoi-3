import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X, Check } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function BusinessProfileModal({ business, onClose }) {
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    business_name: business?.business_name || '',
    business_type: business?.business_type || 'salon',
    phone: business?.phone || '',
    address: business?.address || '',
    website_url: business?.website_url || ''
  });

  const updateMutation = useMutation({
    mutationFn: async (data) => {
      await base44.entities.Business.update(business.id, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['business']);
      onClose();
    }
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    updateMutation.mutate(formData);
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/80 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="w-full max-w-lg bg-black border border-white/[0.08]"
        >
          <div className="border-b border-white/[0.08] p-6 flex items-center justify-between">
            <h2 className="text-sm tracking-[0.15em] text-white/80">COMPLETE YOUR PROFILE</h2>
            <button onClick={onClose} className="text-white/40 hover:text-white/80 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-6">
            <div>
              <label className="text-xs text-white/40 mb-2 block tracking-wide">BUSINESS NAME *</label>
              <input
                type="text"
                value={formData.business_name}
                onChange={(e) => setFormData({...formData, business_name: e.target.value})}
                className="w-full bg-transparent border border-white/[0.08] px-4 py-2.5 text-sm focus:outline-none focus:border-white/20"
                required
              />
            </div>

            <div>
              <label className="text-xs text-white/40 mb-2 block tracking-wide">BUSINESS TYPE *</label>
              <select
                value={formData.business_type}
                onChange={(e) => setFormData({...formData, business_type: e.target.value})}
                className="w-full bg-black border border-white/[0.08] px-4 py-2.5 text-sm focus:outline-none focus:border-white/20"
              >
                <option value="salon">Salon</option>
                <option value="spa">Spa</option>
                <option value="barbershop">Barbershop</option>
                <option value="medspa">Medspa</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-white/40 mb-2 block tracking-wide">PHONE</label>
              <input
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData({...formData, phone: e.target.value})}
                className="w-full bg-transparent border border-white/[0.08] px-4 py-2.5 text-sm focus:outline-none focus:border-white/20"
              />
            </div>

            <div>
              <label className="text-xs text-white/40 mb-2 block tracking-wide">ADDRESS</label>
              <input
                type="text"
                value={formData.address}
                onChange={(e) => setFormData({...formData, address: e.target.value})}
                className="w-full bg-transparent border border-white/[0.08] px-4 py-2.5 text-sm focus:outline-none focus:border-white/20"
              />
            </div>

            <div>
              <label className="text-xs text-white/40 mb-2 block tracking-wide">WEBSITE</label>
              <input
                type="url"
                value={formData.website_url}
                onChange={(e) => setFormData({...formData, website_url: e.target.value})}
                className="w-full bg-transparent border border-white/[0.08] px-4 py-2.5 text-sm focus:outline-none focus:border-white/20"
              />
            </div>

            <button
              type="submit"
              disabled={updateMutation.isPending}
              className="w-full border border-white/[0.08] px-6 py-3 text-sm tracking-wide hover:border-white/20 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {updateMutation.isPending ? 'Saving...' : (
                <>
                  <Check className="w-4 h-4" />
                  Complete Profile
                </>
              )}
            </button>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}