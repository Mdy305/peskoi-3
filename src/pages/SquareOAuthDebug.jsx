import React from "react";
import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Copy, CheckCircle2 } from "lucide-react";

export default function SquareOAuthDebug() {
  const [copied, setCopied] = React.useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['squareConfig'],
    queryFn: async () => {
      const res = await base44.functions.invoke('getSquareOAuthConfig', {});
      return res.data;
    }
  });

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-white/40" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white p-6">
      <div className="max-w-2xl mx-auto">
        <h1 className="text-2xl font-light mb-8 tracking-wide">Square OAuth Configuration</h1>
        
        <div className="space-y-6">
          <div className="border border-white/[0.08] p-6">
            <h2 className="text-sm text-white/40 mb-3">REDIRECT URI</h2>
            <div className="flex items-center gap-3">
              <code className="flex-1 bg-white/5 px-4 py-3 text-sm break-all">
                {data?.redirect_uri || 'Loading...'}
              </code>
              <button
                onClick={() => copyToClipboard(data?.redirect_uri)}
                className="border border-white/[0.08] p-3 hover:border-white/20 transition-colors"
              >
                {copied ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="border border-white/[0.08] p-6">
            <h2 className="text-sm text-white/40 mb-3">APPLICATION ID</h2>
            <code className="block bg-white/5 px-4 py-3 text-sm break-all">
              {data?.client_id || 'Not configured'}
            </code>
          </div>

          <div className="border border-white/[0.08] p-6">
            <h2 className="text-sm text-white/40 mb-3">ENVIRONMENT</h2>
            <code className="block bg-white/5 px-4 py-3 text-sm">
              {data?.environment || 'production'}
            </code>
          </div>

          <div className="border border-white/[0.08] p-6 bg-white/5">
            <h2 className="text-sm text-white/40 mb-3">STEPS TO FIX</h2>
            <ol className="text-sm space-y-2 text-white/80 list-decimal list-inside">
              <li>Go to Square Developer Dashboard</li>
              <li>Select your application</li>
              <li>Click "OAuth" tab</li>
              <li>Under "Redirect URLs", click "Add URL"</li>
              <li>Paste the exact redirect URI shown above</li>
              <li>Click "Save"</li>
              <li>Return here and try connecting again</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}