import { BaseBookingAdapter } from './baseAdapter.js';

export class SquareAdapter extends BaseBookingAdapter {
  constructor(config) {
    super(config);
    this.accessToken = config.accessToken;
    this.locationId = config.locationId;
    this.isSandbox = config.isSandbox || false;
    this.baseUrl = this.isSandbox 
      ? 'https://connect.squareupsandbox.com' 
      : 'https://connect.squareup.com';
  }

  async getAvailability(serviceId, date, staffId = null) {
    const response = await fetch(`${this.baseUrl}/v2/bookings/availability/search`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        query: {
          filter: {
            location_id: this.locationId,
            segment_filters: [{
              service_variation_id: serviceId,
              team_member_id_filter: staffId ? { any: [staffId] } : undefined
            }],
            start_at_range: {
              start_at: `${date}T00:00:00Z`,
              end_at: `${date}T23:59:59Z`
            }
          }
        }
      })
    });

    if (!response.ok) throw new Error(`Square API error: ${response.status}`);
    const data = await response.json();
    return data.availabilities || [];
  }

  async createBooking(bookingData) {
    const response = await fetch(`${this.baseUrl}/v2/bookings`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        booking: {
          location_id: this.locationId,
          customer_id: bookingData.customerId,
          start_at: bookingData.startAt,
          appointment_segments: [{
            service_variation_id: bookingData.serviceId,
            service_variation_version: bookingData.serviceVersion,
            team_member_id: bookingData.staffId,
            duration_minutes: bookingData.durationMinutes
          }],
          customer_note: bookingData.notes
        }
      })
    });

    if (!response.ok) throw new Error(`Square booking failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.booking);
  }

  async updateBooking(bookingId, updateData) {
    const response = await fetch(`${this.baseUrl}/v2/bookings/${bookingId}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({ booking: updateData })
    });

    if (!response.ok) throw new Error(`Square update failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.booking);
  }

  async cancelBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/v2/bookings/${bookingId}/cancel`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      }
    });

    if (!response.ok) throw new Error(`Square cancel failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.booking);
  }

  async getBooking(bookingId) {
    const response = await fetch(`${this.baseUrl}/v2/bookings/${bookingId}`, {
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Square-Version': '2024-12-18'
      }
    });

    if (!response.ok) throw new Error(`Square get booking failed: ${response.status}`);
    const data = await response.json();
    return this.normalizeBooking(data.booking);
  }

  async listBookings(filters = {}) {
    const response = await fetch(`${this.baseUrl}/v2/bookings`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        location_id: this.locationId,
        ...filters
      })
    });

    if (!response.ok) throw new Error(`Square list bookings failed: ${response.status}`);
    const data = await response.json();
    return (data.bookings || []).map(b => this.normalizeBooking(b));
  }

  async getCustomer(customerId) {
    const response = await fetch(`${this.baseUrl}/v2/customers/${customerId}`, {
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Square-Version': '2024-12-18'
      }
    });

    if (!response.ok) throw new Error(`Square get customer failed: ${response.status}`);
    const data = await response.json();
    return data.customer;
  }

  async createCustomer(customerData) {
    const response = await fetch(`${this.baseUrl}/v2/customers`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        given_name: customerData.firstName,
        family_name: customerData.lastName,
        email_address: customerData.email,
        phone_number: customerData.phone
      })
    });

    if (!response.ok) throw new Error(`Square create customer failed: ${response.status}`);
    const data = await response.json();
    return data.customer;
  }

  async searchCustomers(query) {
    const response = await fetch(`${this.baseUrl}/v2/customers/search`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        query: {
          filter: {
            email_address: { exact: query }
          }
        }
      })
    });

    if (!response.ok) throw new Error(`Square search customers failed: ${response.status}`);
    const data = await response.json();
    return data.customers || [];
  }

  async getServices() {
    const response = await fetch(`${this.baseUrl}/v2/catalog/list?types=ITEM`, {
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Square-Version': '2024-12-18'
      }
    });

    if (!response.ok) throw new Error(`Square get services failed: ${response.status}`);
    const data = await response.json();
    return (data.objects || []).filter(obj => 
      obj.type === 'ITEM' && 
      obj.item_data?.variations?.some(v => v.item_variation_data?.service_duration)
    );
  }

  async getService(serviceId) {
    const response = await fetch(`${this.baseUrl}/v2/catalog/object/${serviceId}`, {
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Square-Version': '2024-12-18'
      }
    });

    if (!response.ok) throw new Error(`Square get service failed: ${response.status}`);
    const data = await response.json();
    return data.object;
  }

  async getStaff() {
    const response = await fetch(`${this.baseUrl}/v2/team-members/search`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'Square-Version': '2024-12-18'
      },
      body: JSON.stringify({
        query: {
          filter: {
            location_ids: [this.locationId],
            status: 'ACTIVE'
          }
        }
      })
    });

    if (!response.ok) throw new Error(`Square get staff failed: ${response.status}`);
    const data = await response.json();
    return data.team_members || [];
  }

  async validateConnection() {
    try {
      const response = await fetch(`${this.baseUrl}/v2/locations/${this.locationId}`, {
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Square-Version': '2024-12-18'
        }
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}