import { BaseBookingAdapter } from './baseAdapter.js';

export class CalendlyAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.apiKey = config.apiKey;
    this.organizationUri = config.organizationUri;
    this.baseUrl = 'https://api.calendly.com';
  }

  async getAvailability(serviceId, date, staffId = null) {
    // Calendly uses event types, not services
    const response = await fetch(`${this.baseUrl}/event_type_available_times?event_type=${serviceId}&start_time=${date}T00:00:00Z&end_time=${date}T23:59:59Z`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Calendly API error: ${response.status}`);
    return await response.json();
  }

  async createBooking(bookingData) {
    // Calendly uses invitee scheduling
    const response = await fetch(`${this.baseUrl}/scheduled_events`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        event_type: bookingData.serviceId,
        invitee: {
          email: bookingData.customerEmail,
          name: bookingData.customerName
        },
        start_time: bookingData.startAt,
        timezone: 'America/New_York'
      })
    });

    if (!response.ok) throw new Error(`Calendly booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async updateBooking(bookingId, updateData) {
    // Calendly doesn't support direct updates, only cancellation and rebooking
    throw new Error('Calendly does not support booking updates. Cancel and rebook instead.');
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/scheduled_events/${bookingId}/cancellation`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        reason: 'Cancelled by LOLA'
      })
    });

    if (!response.ok) throw new Error(`Calendly cancel failed: ${response.status}`);
    return { id: bookingId, status: 'cancelled' };
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/scheduled_events/${bookingId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Calendly get booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/scheduled_events?organization=${this.organizationUri}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Calendly list bookings failed: ${response.status}`);
    const data = await response.json();
    return (data.collection || []).map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    // Calendly doesn't have a customer API, only invitees
    throw new Error('Calendly does not support customer retrieval');
  }

  async createCustomer(customerData) {
    // Calendly creates invitees during booking
    return {
      email: customerData.email,
      name: `${customerData.firstName} ${customerData.lastName}`
    };
  }

  async searchCustomers(query) {
    // Calendly doesn't support customer search
    return [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/event_types?organization=${this.organizationUri}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Calendly get services failed: ${response.status}`);
    const data = await response.json();
    return data.collection || [];
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/event_types/${serviceId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Calendly get service failed: ${response.status}`);
    return await response.json();
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/organization_memberships?organization=${this.organizationUri}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Calendly get staff failed: ${response.status}`);
    const data = await response.json();
    return data.collection || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/users/me`, {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}