import React, { useState, useEffect } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ShoppingCart, Plus, Minus, Loader2 } from "lucide-react";
import { usePlatform } from "@/components/providers/PlatformProvider";

export default function Products() {
  const [analyzing, setAnalyzing] = useState(false);
  const [cart, setCart] = useState([]);
  const [checkingOut, setCheckingOut] = useState(false);
  const queryClient = useQueryClient();
  const platform = usePlatform();
  
  const [orderSuccess, setOrderSuccess] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('order_success') === 'true') {
      setOrderSuccess(true);
      setTimeout(() => setOrderSuccess(false), 5000);
      // Clear URL params
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const { data: products = [], isLoading: productsLoading } = useQuery({
    queryKey: ["products"],
    queryFn: () => base44.entities.Product.filter({ is_active: true }),
    enabled: platform.connected,
    retry: false
  });

  const { data: insights = [], isLoading } = useQuery({
    queryKey: ["inventoryInsights"],
    queryFn: () => base44.entities.InventoryInsight.list("-analysis_date"),
    enabled: platform.connected,
    refetchOnWindowFocus: false,
    retry: false
  });

  const analyzeMutation = useMutation({
    mutationFn: async () => {
      const res = await base44.functions.invoke("analyzeInventory", {});
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries(["inventoryInsights"]);
      setAnalyzing(false);
    }
  });

  const handleAnalyze = () => {
    setAnalyzing(true);
    analyzeMutation.mutate();
  };

  const checkoutMutation = useMutation({
    mutationFn: async (checkoutData) => {
      const res = await base44.functions.invoke('stripeProductCheckout', checkoutData);
      return res.data;
    },
    onSuccess: (data) => {
      if (data.checkout_url) {
        window.location.href = data.checkout_url;
      }
    },
    onSettled: () => {
      setCheckingOut(false);
    }
  });

  const addToCart = (product) => {
    setCart(prev => {
      const existing = prev.find(item => item.product_id === product.id);
      if (existing) {
        return prev.map(item => 
          item.product_id === product.id 
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [...prev, { product_id: product.id, product_name: product.name, quantity: 1, price: product.price }];
    });
  };

  const removeFromCart = (productId) => {
    setCart(prev => {
      const existing = prev.find(item => item.product_id === productId);
      if (existing && existing.quantity > 1) {
        return prev.map(item =>
          item.product_id === productId
            ? { ...item, quantity: item.quantity - 1 }
            : item
        );
      }
      return prev.filter(item => item.product_id !== productId);
    });
  };

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    
    setCheckingOut(true);
    
    const user = await base44.auth.me();
    const businesses = await base44.entities.Business.list();
    
    if (!businesses || businesses.length === 0) {
      alert('No business profile found');
      setCheckingOut(false);
      return;
    }

    checkoutMutation.mutate({
      items: cart,
      customer_email: user.email,
      customer_name: user.full_name,
      merchant_id: businesses[0].merchant_id
    });
  };

  const cartTotal = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  const cartItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const reorderNeeded = insights.filter(i => i.reorder_recommended);
  const critical = insights.filter(i => i.status === 'critical');
  const stagnant = insights.filter(i => i.status === 'stagnant');

  if (isLoading || productsLoading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-white/40" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="max-w-4xl mx-auto px-6 py-20">

        {/* Order Success Message */}
        {orderSuccess && (
          <div className="mb-8 border border-white/20 bg-white/5 p-6 text-center">
            <p className="text-sm text-white/80">Order completed successfully! Thank you for your purchase.</p>
          </div>
        )}

        {/* Shopping Cart */}
        {cart.length > 0 && (
          <div className="mb-12 border border-white/[0.08] p-6">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-white/40" />
                <h2 className="text-xs text-white/40 tracking-[0.15em] uppercase">Cart ({cartItemCount})</h2>
              </div>
              <p className="text-sm text-white/80">${cartTotal.toFixed(2)}</p>
            </div>

            <div className="space-y-4 mb-6">
              {cart.map(item => (
                <div key={item.product_id} className="flex items-center justify-between pb-4 border-b border-white/[0.05]">
                  <div>
                    <p className="text-sm text-white/80">{item.product_name}</p>
                    <p className="text-xs text-white/40 mt-1">${item.price} each</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => removeFromCart(item.product_id)}
                      className="text-white/40 hover:text-white/80 transition-colors"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="text-sm text-white/80 w-8 text-center">{item.quantity}</span>
                    <button
                      onClick={() => {
                        const product = products.find(p => p.id === item.product_id);
                        if (product) addToCart(product);
                      }}
                      className="text-white/40 hover:text-white/80 transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={handleCheckout}
              disabled={checkingOut}
              className="w-full border border-white/[0.08] px-6 py-3 text-sm tracking-wide hover:border-white/20 transition-colors disabled:opacity-50"
            >
              {checkingOut ? 'Processing...' : 'Checkout'}
            </button>
          </div>
        )}

        {/* Products for Sale */}
        {products.length > 0 && (
          <div className="mb-12">
            <h2 className="text-xs text-white/40 tracking-[0.15em] uppercase mb-6">Products</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {products.map(product => (
                <div key={product.id} className="border border-white/[0.08] p-6">
                  {product.image_url && (
                    <img 
                      src={product.image_url} 
                      alt={product.name}
                      className="w-full h-48 object-cover mb-4 opacity-80"
                    />
                  )}
                  <h3 className="text-sm text-white/80 mb-2">{product.name}</h3>
                  {product.description && (
                    <p className="text-xs text-white/40 mb-4">{product.description}</p>
                  )}
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-white/80">${product.price.toFixed(2)}</p>
                    <button
                      onClick={() => addToCart(product)}
                      className="border border-white/[0.08] px-4 py-2 text-xs tracking-wide hover:border-white/20 transition-colors"
                    >
                      Add to Cart
                    </button>
                  </div>
                  {product.stock_quantity !== undefined && (
                    <p className="text-xs text-white/30 mt-2">
                      {product.stock_quantity} in stock
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Inventory Analytics */}

        {insights.length === 0 ? (
          <div className="space-y-8">
            <p className="text-white/40 text-sm tracking-wide">
              No inventory data
            </p>
            <button
              onClick={handleAnalyze}
              disabled={analyzing}
              className="text-white/60 hover:text-white text-sm tracking-wide transition-colors disabled:opacity-40"
            >
              {analyzing ? 'Analyzing...' : 'Analyze inventory'}
            </button>
          </div>
        ) : (
          <div className="space-y-12">

            {/* Critical Items */}
            {critical.length > 0 && (
              <div className="space-y-6">
                <h2 className="text-xs text-white/40 tracking-widest">CRITICAL</h2>
                {critical.map(item => (
                  <div key={item.id} className="border-b border-white/[0.05] pb-6">
                    <p className="text-white text-sm tracking-wide">{item.product_name}</p>
                    <p className="text-white/40 text-xs mt-2">
                      Out of stock — Reorder {item.suggested_quantity} units
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Reorder Recommended */}
            {reorderNeeded.filter(i => i.status !== 'critical').length > 0 && (
              <div className="space-y-6">
                <h2 className="text-xs text-white/40 tracking-widest">REORDER</h2>
                {reorderNeeded.filter(i => i.status !== 'critical').map(item => (
                  <div key={item.id} className="border-b border-white/[0.05] pb-6">
                    <p className="text-white/80 text-sm tracking-wide">{item.product_name}</p>
                    <p className="text-white/40 text-xs mt-2">
                      {item.current_stock} units — {item.predicted_days_remaining} days remaining
                    </p>
                    <p className="text-white/30 text-xs mt-1">
                      Suggested: {item.suggested_quantity} units
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Stagnant Items */}
            {stagnant.length > 0 && (
              <div className="space-y-6">
                <h2 className="text-xs text-white/40 tracking-widest">STAGNANT</h2>
                {stagnant.slice(0, 5).map(item => (
                  <div key={item.id} className="border-b border-white/[0.05] pb-6">
                    <p className="text-white/60 text-sm tracking-wide">{item.product_name}</p>
                    <p className="text-white/30 text-xs mt-2">
                      {item.current_stock} units — No sales in 90 days
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Refresh */}
            <button
              onClick={handleAnalyze}
              disabled={analyzing}
              className="text-white/40 hover:text-white/70 text-xs tracking-wide transition-colors disabled:opacity-40"
            >
              {analyzing ? 'Analyzing...' : 'Refresh analysis'}
            </button>

          </div>
        )}

      </div>
    </div>
  );
}