import React, { createContext, useContext, useState, useEffect } from 'react';
import { base44 } from '@/api/base44Client';

const PlatformContext = createContext();

export const usePlatform = () => {
  const context = useContext(PlatformContext);
  if (!context) {
    throw new Error('usePlatform must be used within PlatformProvider');
  }
  return context;
};

export default function PlatformProvider({ children }) {
  const [state, setState] = useState({
    connected: false,
    loading: true,
    platform: null,
    businessName: null,
    error: null
  });

  const fetchConnection = async () => {
    try {
      setState(prev => ({ ...prev, loading: true }));
      
      const businesses = await base44.entities.Business.list();
      
      if (businesses.length > 0) {
        const business = businesses[0];
        setState({
          connected: true,
          loading: false,
          platform: business.booking_platform || 'square',
          businessName: business.business_name,
          error: null
        });
      } else {
        setState({
          connected: false,
          loading: false,
          platform: null,
          businessName: null,
          error: null
        });
      }
    } catch (error) {
      console.error('Platform connection check failed:', error);
      setState({
        connected: false,
        loading: false,
        platform: null,
        businessName: null,
        error: error.message
      });
    }
  };

  useEffect(() => {
    fetchConnection();
  }, []);

  return (
    <PlatformContext.Provider value={{ ...state, refresh: fetchConnection }}>
      {children}
    </PlatformContext.Provider>
  );
}