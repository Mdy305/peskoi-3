import { BaseBookingAdapter } from './baseAdapter.js';

export class VagaroAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.apiKey = config.apiKey;
    this.merchantId = config.merchantId;
    this.baseUrl = 'https://www.vagaro.com/api/v1';
  }

  async getAvailability(serviceId, date, staffId = null) {
    const response = await fetch(`${this.baseUrl}/merchants/${this.merchantId}/availability`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        service_id: serviceId,
        date,
        employee_id: staffId
      })
    });

    if (!response.ok) throw new Error(`Vagaro API error: ${response.status}`);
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
        merchant_id: this.merchantId,
        customer_id: bookingData.customerId,
        service_id: bookingData.serviceId,
        employee_id: bookingData.staffId,
        start_datetime: bookingData.startAt,
        notes: bookingData.notes
      })
    });

    if (!response.ok) throw new Error(`Vagaro booking failed: ${response.status}`);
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

    if (!response.ok) throw new Error(`Vagaro update failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro cancel failed: ${response.status}`);
    return { id: bookingId, status: 'cancelled' };
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro get booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/merchants/${this.merchantId}/appointments`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro list bookings failed: ${response.status}`);
    const data = await response.json();
    return (data.appointments || []).map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    const response = await fetch(`${this.baseUrl}/customers/${customerId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro get customer failed: ${response.status}`);
    return await response.json();
  }

  async createCustomer(customerData) {
    const response = await fetch(`${this.baseUrl}/customers`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        first_name: customerData.firstName,
        last_name: customerData.lastName,
        email: customerData.email,
        phone: customerData.phone,
        merchant_id: this.merchantId
      })
    });

    if (!response.ok) throw new Error(`Vagaro create customer failed: ${response.status}`);
    return await response.json();
  }

  async searchCustomers(query) {
    const response = await fetch(`${this.baseUrl}/merchants/${this.merchantId}/customers/search?q=${encodeURIComponent(query)}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro search failed: ${response.status}`);
    const data = await response.json();
    return data.customers || [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/merchants/${this.merchantId}/services`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro get services failed: ${response.status}`);
    const data = await response.json();
    return data.services || [];
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/services/${serviceId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro get service failed: ${response.status}`);
    return await response.json();
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/merchants/${this.merchantId}/employees`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Vagaro get staff failed: ${response.status}`);
    const data = await response.json();
    return data.employees || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/merchants/${this.merchantId}`, {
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