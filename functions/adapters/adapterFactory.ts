import { SquareAdapter } from './squareAdapter.js';
import { FreshaAdapter } from './freshaAdapter.js';
import { VagaroAdapter } from './vagaroAdapter.js';
import { MindbodyAdapter } from './mindbodyAdapter.js';
import { BookerAdapter } from './bookerAdapter.js';
import { CalendlyAdapter } from './calendlyAdapter.js';
import { WixAdapter } from './wixAdapter.js';
import { BoulevardAdapter } from './boulevardAdapter.js';
import { GlossGeniusAdapter } from './glossgeniusAdapter.js';

/**
 * Adapter Factory
 * Creates the appropriate booking adapter based on platform
 */
export async function createBookingAdapter(base44, merchantId) {
  // Fetch business config to determine platform
  const businesses = await base44.asServiceRole.entities.Business.filter({
    merchant_id: merchantId
  });

  if (businesses.length === 0) {
    throw new Error('Business not found');
  }

  const business = businesses[0];
  const platform = business.booking_platform || 'square'; // default to Square

  switch (platform.toLowerCase()) {
    case 'square':
      return await createSquareAdapter(base44, merchantId);
    
    case 'fresha':
      return new FreshaAdapter({
        platform: 'fresha',
        apiKey: business.fresha_api_key,
        businessId: business.fresha_business_id
      });
    
    case 'vagaro':
      return new VagaroAdapter({
        platform: 'vagaro',
        apiKey: business.vagaro_api_key,
        merchantId: business.vagaro_merchant_id
      });
    
    case 'mindbody':
      return new MindbodyAdapter({
        platform: 'mindbody',
        apiKey: business.mindbody_api_key,
        siteId: business.mindbody_site_id
      });
    
    case 'booker':
      return new BookerAdapter({
        platform: 'booker',
        apiKey: business.booker_api_key,
        locationId: business.booker_location_id
      });
    
    case 'calendly':
      return new CalendlyAdapter({
        platform: 'calendly',
        apiKey: business.calendly_api_key,
        organizationUri: business.calendly_organization_uri
      });
    
    case 'wix':
      return new WixAdapter({
        platform: 'wix',
        apiKey: business.wix_api_key,
        siteId: business.wix_site_id
      });
    
    case 'boulevard':
      return new BoulevardAdapter({
        platform: 'boulevard',
        apiKey: business.boulevard_api_key,
        businessId: business.boulevard_business_id
      });
    
    case 'glossgenius':
      return new GlossGeniusAdapter({
        platform: 'glossgenius',
        apiKey: business.glossgenius_api_key,
        businessId: business.glossgenius_business_id
      });
    
    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

async function createSquareAdapter(base44, merchantId) {
  const connections = await base44.asServiceRole.entities.SquareConnection.filter({
    merchant_id: merchantId,
    status: 'active'
  });

  if (connections.length === 0) {
    throw new Error('Square connection not found');
  }

  const connection = connections[0];

  return new SquareAdapter({
    platform: 'square',
    accessToken: connection.access_token,
    locationId: connection.location_id,
    isSandbox: connection.is_sandbox
  });
}

/**
 * Validate platform credentials
 */
export async function validatePlatformConnection(platform, config) {
  let adapter;

  switch (platform.toLowerCase()) {
    case 'square':
      adapter = new SquareAdapter(config);
      break;
    case 'fresha':
      adapter = new FreshaAdapter(config);
      break;
    case 'vagaro':
      adapter = new VagaroAdapter(config);
      break;
    case 'mindbody':
      adapter = new MindbodyAdapter(config);
      break;
    case 'booker':
      adapter = new BookerAdapter(config);
      break;
    case 'calendly':
      adapter = new CalendlyAdapter(config);
      break;
    case 'wix':
      adapter = new WixAdapter(config);
      break;
    case 'boulevard':
      adapter = new BoulevardAdapter(config);
      break;
    case 'glossgenius':
      adapter = new GlossGeniusAdapter(config);
      break;
    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }

  return await adapter.validateConnection();
}