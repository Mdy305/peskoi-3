import { BaseBookingAdapter } from './baseAdapter.js';

export class FreshaAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.apiKey = config.apiKey;
    this.businessId = config.businessId;
    this.baseUrl = 'https://api.fresha.com/v2';
  }

  async getAvailability(serviceId, date, staffId = null) {
    const response = await fetch(`${this.baseUrl}/businesses/${this.businessId}/availability`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        service_id: serviceId,
        date,
        staff_id: staffId
      })
    });

    if (!response.ok) throw new Error(`Fresha API error: ${response.status}`);
    return await response.json();
  }

  async createBooking(bookingData) {
    const response = await fetch(`${this.baseUrl}/businesses/${this.businessId}/appointments`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        client_id: bookingData.customerId,
        service_id: bookingData.serviceId,
        staff_id: bookingData.staffId,
        start_time: bookingData.startAt,
        notes: bookingData.notes
      })
    });

    if (!response.ok) throw new Error(`Fresha booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async updateBooking(bookingId, updateData) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(updateData)
    });

    if (!response.ok) throw new Error(`Fresha update failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}/cancel`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) throw new Error(`Fresha cancel failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Fresha get booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/businesses/${this.businessId}/appointments`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Fresha list bookings failed: ${response.status}`);
    const data = await response.json();
    return data.appointments.map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    const response = await fetch(`${this.baseUrl}/clients/${customerId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Fresha get customer failed: ${response.status}`);
    return await response.json();
  }

  async createCustomer(customerData) {
    const response = await fetch(`${this.baseUrl}/clients`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        first_name: customerData.firstName,
        last_name: customerData.lastName,
        email: customerData.email,
        phone: customerData.phone
      })
    });

    if (!response.ok) throw new Error(`Fresha create customer failed: ${response.status}`);
    return await response.json();
  }

  async searchCustomers(query) {
    const response = await fetch(`${this.baseUrl}/clients/search?query=${encodeURIComponent(query)}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Fresha search failed: ${response.status}`);
    const data = await response.json();
    return data.clients || [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/businesses/${this.businessId}/services`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Fresha get services failed: ${response.status}`);
    const data = await response.json();
    return data.services || [];
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/services/${serviceId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Fresha get service failed: ${response.status}`);
    return await response.json();
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/businesses/${this.businessId}/staff`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Fresha get staff failed: ${response.status}`);
    const data = await response.json();
    return data.staff || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/businesses/${this.businessId}`, {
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