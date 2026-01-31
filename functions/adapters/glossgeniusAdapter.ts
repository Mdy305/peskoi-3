import { BaseBookingAdapter } from './baseAdapter.js';

export class GlossGeniusAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.apiKey = config.apiKey;
    this.businessId = config.businessId;
    this.baseUrl = 'https://api.glossgenius.com/v1';
  }

  async getAvailability(serviceId, date, staffId = null) {
    const response = await fetch(`${this.baseUrl}/availability`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        business_id: this.businessId,
        service_id: serviceId,
        date,
        staff_id: staffId
      })
    });

    if (!response.ok) throw new Error(`GlossGenius API error: ${response.status}`);
    return await response.json();
  }

  async createBooking(bookingData) {
    const response = await fetch(`${this.baseUrl}/appointments`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        business_id: this.businessId,
        client_id: bookingData.customerId,
        service_id: bookingData.serviceId,
        staff_id: bookingData.staffId,
        start_time: bookingData.startAt,
        notes: bookingData.notes
      })
    });

    if (!response.ok) throw new Error(`GlossGenius booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async updateBooking(bookingId, updateData) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(updateData)
    });

    if (!response.ok) throw new Error(`GlossGenius update failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius cancel failed: ${response.status}`);
    return { id: bookingId, status: 'cancelled' };
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius get booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/appointments?business_id=${this.businessId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius list bookings failed: ${response.status}`);
    const data = await response.json();
    return (data.appointments || []).map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    const response = await fetch(`${this.baseUrl}/clients/${customerId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius get customer failed: ${response.status}`);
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
        business_id: this.businessId,
        first_name: customerData.firstName,
        last_name: customerData.lastName,
        email: customerData.email,
        phone: customerData.phone
      })
    });

    if (!response.ok) throw new Error(`GlossGenius create customer failed: ${response.status}`);
    return await response.json();
  }

  async searchCustomers(query) {
    const response = await fetch(`${this.baseUrl}/clients/search?business_id=${this.businessId}&q=${encodeURIComponent(query)}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius search failed: ${response.status}`);
    const data = await response.json();
    return data.clients || [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/services?business_id=${this.businessId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius get services failed: ${response.status}`);
    const data = await response.json();
    return data.services || [];
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/services/${serviceId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius get service failed: ${response.status}`);
    return await response.json();
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/staff?business_id=${this.businessId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`GlossGenius get staff failed: ${response.status}`);
    const data = await response.json();
    return data.staff || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/business/${this.businessId}`, {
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