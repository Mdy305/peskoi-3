import { BaseBookingAdapter } from './baseAdapter.js';

export class WixAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.apiKey = config.apiKey;
    this.siteId = config.siteId;
    this.baseUrl = 'https://www.wixapis.com';
  }

  async getAvailability(serviceId, date, staffId = null) {
    const response = await fetch(`${this.baseUrl}/bookings/v2/availability/query`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({
        query: {
          filter: {
            serviceId,
            startDate: `${date}T00:00:00.000Z`,
            endDate: `${date}T23:59:59.999Z`,
            staffMemberId: staffId
          }
        }
      })
    });

    if (!response.ok) throw new Error(`Wix API error: ${response.status}`);
    return await response.json();
  }

  async createBooking(bookingData) {
    const response = await fetch(`${this.baseUrl}/bookings/v2/bookings`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({
        booking: {
          contactDetails: {
            contactId: bookingData.customerId
          },
          bookingSource: {
            platform: 'OTHER'
          },
          slot: {
            serviceId: bookingData.serviceId,
            startDate: bookingData.startAt,
            staffMemberId: bookingData.staffId
          },
          additionalFields: {
            customText: bookingData.notes
          }
        }
      })
    });

    if (!response.ok) throw new Error(`Wix booking failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.booking);
  }

  async updateBooking(bookingId, updateData) {
    const response = await fetch(`${this.baseUrl}/bookings/v2/bookings/${bookingId}`, {
      method: 'PATCH',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({
        booking: updateData
      })
    });

    if (!response.ok) throw new Error(`Wix update failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.booking);
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/bookings/v2/bookings/${bookingId}/cancel`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Wix cancel failed: ${response.status}`);
    return { id: bookingId, status: 'cancelled' };
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/bookings/v2/bookings/${bookingId}`, {
      headers: {
        'Authorization': this.apiKey,
        'wix-site-id': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Wix get booking failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.booking);
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/bookings/v2/bookings/query`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({
        query: { filter: filters }
      })
    });

    if (!response.ok) throw new Error(`Wix list bookings failed: ${response.status}`);
    const data = await response.json();
    return (data.bookings || []).map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    const response = await fetch(`${this.baseUrl}/contacts/v4/contacts/${customerId}`, {
      headers: {
        'Authorization': this.apiKey,
        'wix-site-id': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Wix get customer failed: ${response.status}`);
    const data = await response.json();
    return data.contact;
  }

  async createCustomer(customerData) {
    const response = await fetch(`${this.baseUrl}/contacts/v4/contacts`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({
        contact: {
          info: {
            name: {
              first: customerData.firstName,
              last: customerData.lastName
            },
            emails: [customerData.email],
            phones: [customerData.phone]
          }
        }
      })
    });

    if (!response.ok) throw new Error(`Wix create customer failed: ${response.status}`);
    const data = await response.json();
    return data.contact;
  }

  async searchCustomers(query) {
    const response = await fetch(`${this.baseUrl}/contacts/v4/contacts/query`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({
        query: {
          filter: {
            'info.emails': query
          }
        }
      })
    });

    if (!response.ok) throw new Error(`Wix search failed: ${response.status}`);
    const data = await response.json();
    return data.contacts || [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/bookings/v2/services/query`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({ query: {} })
    });

    if (!response.ok) throw new Error(`Wix get services failed: ${response.status}`);
    const data = await response.json();
    return data.services || [];
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/bookings/v2/services/${serviceId}`, {
      headers: {
        'Authorization': this.apiKey,
        'wix-site-id': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Wix get service failed: ${response.status}`);
    const data = await response.json();
    return data.service;
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/bookings/v2/resources/query`, {
      method: 'POST',
      headers: {
        'Authorization': this.apiKey,
        'Content-Type': 'application/json',
        'wix-site-id': this.siteId
      },
      body: JSON.stringify({ query: {} })
    });

    if (!response.ok) throw new Error(`Wix get staff failed: ${response.status}`);
    const data = await response.json();
    return data.resources || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/bookings/v2/services/query`, {
        method: 'POST',
        headers: {
          'Authorization': this.apiKey,
          'Content-Type': 'application/json',
          'wix-site-id': this.siteId
        },
        body: JSON.stringify({ query: {} })
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}