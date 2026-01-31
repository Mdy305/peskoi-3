import { BaseBookingAdapter } from './baseAdapter.js';

export class BookerAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.apiKey = config.apiKey;
    this.locationId = config.locationId;
    this.baseUrl = 'https://api.booker.com/v5';
  }

  async getAvailability(serviceId, date, staffId = null) {
    const response = await fetch(`${this.baseUrl}/availability`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        LocationID: this.locationId,
        TreatmentID: serviceId,
        StartDate: date,
        EmployeeID: staffId
      })
    });

    if (!response.ok) throw new Error(`Booker API error: ${response.status}`);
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
        LocationID: this.locationId,
        CustomerID: bookingData.customerId,
        TreatmentID: bookingData.serviceId,
        EmployeeID: bookingData.staffId,
        StartDateTime: bookingData.startAt,
        Notes: bookingData.notes
      })
    });

    if (!response.ok) throw new Error(`Booker booking failed: ${response.status}`);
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

    if (!response.ok) throw new Error(`Booker update failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}/cancel`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker cancel failed: ${response.status}`);
    return { id: bookingId, status: 'cancelled' };
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointments/${bookingId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker get booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/locations/${this.locationId}/appointments`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker list bookings failed: ${response.status}`);
    const data = await response.json();
    return (data.Results || []).map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    const response = await fetch(`${this.baseUrl}/customers/${customerId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker get customer failed: ${response.status}`);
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
        FirstName: customerData.firstName,
        LastName: customerData.lastName,
        Email: customerData.email,
        Phone: customerData.phone,
        LocationID: this.locationId
      })
    });

    if (!response.ok) throw new Error(`Booker create customer failed: ${response.status}`);
    return await response.json();
  }

  async searchCustomers(query) {
    const response = await fetch(`${this.baseUrl}/customers/search?q=${encodeURIComponent(query)}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker search failed: ${response.status}`);
    const data = await response.json();
    return data.Results || [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/locations/${this.locationId}/treatments`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker get services failed: ${response.status}`);
    const data = await response.json();
    return data.Results || [];
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/treatments/${serviceId}`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker get service failed: ${response.status}`);
    return await response.json();
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/locations/${this.locationId}/employees`, {
      headers: {
        'Authorization': `Bearer ${this.apiKey}`
      }
    });

    if (!response.ok) throw new Error(`Booker get staff failed: ${response.status}`);
    const data = await response.json();
    return data.Results || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/locations/${this.locationId}`, {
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