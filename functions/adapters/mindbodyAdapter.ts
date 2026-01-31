import { BaseBookingAdapter } from './baseAdapter.js';

export class MindbodyAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.apiKey = config.apiKey;
    this.siteId = config.siteId;
    this.baseUrl = 'https://api.mindbodyonline.com/public/v6';
  }

  async getAvailability(serviceId, date, staffId = null) {
    const response = await fetch(`${this.baseUrl}/appointment/bookableitems`, {
      method: 'GET',
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) throw new Error(`Mindbody API error: ${response.status}`);
    return await response.json();
  }

  async createBooking(bookingData) {
    const response = await fetch(`${this.baseUrl}/appointment/addappointment`, {
      method: 'POST',
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ClientId: bookingData.customerId,
        SessionTypeId: bookingData.serviceId,
        StaffId: bookingData.staffId,
        StartDateTime: bookingData.startAt,
        Notes: bookingData.notes
      })
    });

    if (!response.ok) throw new Error(`Mindbody booking failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async updateBooking(bookingId, updateData) {
    const response = await fetch(`${this.baseUrl}/appointment/updateappointment`, {
      method: 'POST',
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        AppointmentId: bookingId,
        ...updateData
      })
    });

    if (!response.ok) throw new Error(`Mindbody update failed: ${response.status}`);
    return this.normalizeBooking(await response.json());
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointment/cancelappointment`, {
      method: 'POST',
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        AppointmentId: bookingId
      })
    });

    if (!response.ok) throw new Error(`Mindbody cancel failed: ${response.status}`);
    return { id: bookingId, status: 'cancelled' };
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/appointment/appointments?AppointmentIds=${bookingId}`, {
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Mindbody get booking failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.Appointments[0]);
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/appointment/appointments`, {
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Mindbody list bookings failed: ${response.status}`);
    const data = await response.json();
    return (data.Appointments || []).map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    const response = await fetch(`${this.baseUrl}/client/clients?ClientIds=${customerId}`, {
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Mindbody get customer failed: ${response.status}`);
    const data = await response.json();
    return data.Clients[0];
  }

  async createCustomer(customerData) {
    const response = await fetch(`${this.baseUrl}/client/addclient`, {
      method: 'POST',
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        FirstName: customerData.firstName,
        LastName: customerData.lastName,
        Email: customerData.email,
        MobilePhone: customerData.phone
      })
    });

    if (!response.ok) throw new Error(`Mindbody create customer failed: ${response.status}`);
    const data = await response.json();
    return data.Client;
  }

  async searchCustomers(query) {
    const response = await fetch(`${this.baseUrl}/client/clients?SearchText=${encodeURIComponent(query)}`, {
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Mindbody search failed: ${response.status}`);
    const data = await response.json();
    return data.Clients || [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/site/sessiontypes`, {
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Mindbody get services failed: ${response.status}`);
    const data = await response.json();
    return data.SessionTypes || [];
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/site/sessiontypes?SessionTypeIds=${serviceId}`, {
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Mindbody get service failed: ${response.status}`);
    const data = await response.json();
    return data.SessionTypes[0];
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/staff/staff`, {
      headers: {
        'Api-Key': this.apiKey,
        'SiteId': this.siteId
      }
    });

    if (!response.ok) throw new Error(`Mindbody get staff failed: ${response.status}`);
    const data = await response.json();
    return data.StaffMembers || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/site/sites`, {
        headers: {
          'Api-Key': this.apiKey,
          'SiteId': this.siteId
        }
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}