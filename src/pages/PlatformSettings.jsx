import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

const platforms = [
  { id: 'square', name: 'Square', fields: [] },
  { id: 'fresha', name: 'Fresha', fields: ['fresha_api_key', 'fresha_business_id'] },
  { id: 'vagaro', name: 'Vagaro', fields: ['vagaro_api_key', 'vagaro_merchant_id'] },
  { id: 'boulevard', name: 'Boulevard', fields: ['boulevard_api_key', 'boulevard_business_id'] },
  { id: 'glossgenius', name: 'GlossGenius', fields: ['glossgenius_api_key', 'glossgenius_business_id'] },
  { id: 'mindbody', name: 'Mindbody', fields: ['mindbody_api_key', 'mindbody_site_id'] },
  { id: 'booker', name: 'Booker', fields: ['booker_api_key', 'booker_location_id'] },
  { id: 'calendly', name: 'Calendly', fields: ['calendly_api_key', 'calendly_organization_uri'] },
  { id: 'wix', name: 'Wix', fields: ['wix_api_key', 'wix_site_id'] },
  { id: 'custom', name: 'Custom API', fields: [] }
];

export default function PlatformSettings() {
  const queryClient = useQueryClient();
  const [selectedPlatform, setSelectedPlatform] = useState('square');
  const [credentials, setCredentials] = useState({});
  const [error, setError] = useState(null);

  const { data: business, isLoading } = useQuery({
    queryKey: ['business'],
    queryFn: async () => {
      const businesses = await base44.entities.Business.list();
      return businesses[0];
    }
  });

  const updatePlatformMutation = useMutation({
    mutationFn: async (data) => {
      return await base44.entities.Business.update(business.id, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['business'] });
    }
  });

  const validateMutation = useMutation({
    mutationFn: async ({ platform, config }) => {
      const res = await base44.functions.invoke('validatePlatform', {
        platform,
        config
      });
      return res.data;
    }
  });

  const handleSave = async () => {
    setError(null);
    if (selectedPlatform === 'square') {
      // Trigger Square OAuth
      try {
        const result = await base44.functions.invoke('squareOAuthInit', {});
        if (result.data?.authorization_url) {
          window.location.href = result.data.authorization_url;
        } else {
          setError('No authorization URL returned from Square');
        }
      } catch (err) {
        console.error('Square OAuth failed:', err);
        setError(err.message || 'Failed to connect to Square');
      }
    } else {
      // Save credentials for other platforms
      try {
        const updateData = {
          booking_platform: selectedPlatform,
          ...credentials
        };
        await updatePlatformMutation.mutateAsync(updateData);
      } catch (err) {
        setError(err.message || 'Failed to save platform settings');
      }
    }
  };

  const handleValidate = async () => {
    const platform = platforms.find(p => p.id === selectedPlatform);
    const config = {};
    platform.fields.forEach(field => {
      config[field] = credentials[field] || business?.[field];
    });
    await validateMutation.mutateAsync({ platform: selectedPlatform, config });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-white/40" />
      </div>
    );
  }

  const currentPlatform = business?.booking_platform || 'square';

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-3xl mx-auto px-6 py-20">
        <h1 className="text-2xl font-light mb-12 tracking-[0.2em]">BOOKING PLATFORM</h1>

        <div className="space-y-8">
          <div>
            <p className="text-xs text-white/40 mb-4 tracking-[0.15em] uppercase">Select Platform</p>
            <div className="grid grid-cols-2 gap-3">
              {platforms.map(platform => (
                <button
                  key={platform.id}
                  onClick={() => setSelectedPlatform(platform.id)}
                  className={`border p-4 text-left transition-all ${
                    selectedPlatform === platform.id
                      ? 'border-white bg-white/5'
                      : 'border-white/[0.08] hover:border-white/20'
                  }`}
                >
                  <p className="text-sm tracking-wide">{platform.name}</p>
                  {currentPlatform === platform.id && (
                    <p className="text-xs text-white/40 mt-1">Active</p>
                  )}
                </button>
              ))}
            </div>
          </div>

          {selectedPlatform !== 'square' && selectedPlatform !== 'custom' && (
            <div className="border border-white/[0.08] p-6">
              <p className="text-xs text-white/40 mb-6 tracking-[0.15em] uppercase">
                {platforms.find(p => p.id === selectedPlatform)?.name} Credentials
              </p>
              <div className="space-y-4">
                {platforms.find(p => p.id === selectedPlatform)?.fields.map(field => (
                  <div key={field}>
                    <label className="text-xs text-white/60 block mb-2">
                      {field.replace(/_/g, ' ').toUpperCase()}
                    </label>
                    <input
                      type="text"
                      value={credentials[field] || business?.[field] || ''}
                      onChange={(e) => setCredentials({...credentials, [field]: e.target.value})}
                      className="w-full bg-transparent border border-white/[0.08] px-4 py-2.5 text-sm focus:outline-none focus:border-white/20"
                      placeholder={`Enter ${field.replace(/_/g, ' ')}`}
                    />
                  </div>
                ))}
              </div>

              <div className="flex gap-3 mt-6">
                <button
                  onClick={handleValidate}
                  disabled={validateMutation.isPending}
                  className="border border-white/[0.08] px-6 py-2.5 text-xs tracking-wide hover:border-white/20 transition-colors disabled:opacity-50"
                >
                  {validateMutation.isPending ? 'Validating...' : 'Test Connection'}
                </button>
                {validateMutation.data && (
                  <div className="flex items-center gap-2">
                    {validateMutation.data.valid ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-green-500" />
                        <span className="text-xs text-green-500">Connected</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-4 h-4 text-red-500" />
                        <span className="text-xs text-red-500">Failed</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            onClick={handleSave}
            disabled={updatePlatformMutation.isPending || (selectedPlatform !== 'square' && selectedPlatform !== 'custom' && !Object.keys(credentials).length)}
            className="w-full border border-white/[0.08] px-6 py-3 text-sm tracking-wide hover:border-white/20 transition-colors disabled:opacity-50"
          >
            {updatePlatformMutation.isPending ? 'Saving...' : selectedPlatform === 'square' ? 'Connect Square' : 'Save Platform Settings'}
          </button>

          {updatePlatformMutation.isSuccess && (
            <div className="border border-green-500/20 bg-green-500/10 p-4">
              <p className="text-sm text-green-500">Platform settings saved successfully</p>
            </div>
          )}

          {error && (
            <div className="border border-red-500/20 bg-red-500/10 p-4">
              <p className="text-sm text-red-500">{error}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}