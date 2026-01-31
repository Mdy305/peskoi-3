/**
 * Base Booking Platform Adapter
 * All platform adapters must implement this interface
 */

export class BaseBookingAdapter {
  constructor(config) {
    this.config = config;
  }

  // Core booking operations
  async getAvailability(serviceId, date, staffId = null) {
    throw new Error('getAvailability must be implemented');
  }

  async createBooking(bookingData) {
    throw new Error('createBooking must be implemented');
  }

  async updateBooking(bookingId, updateData) {
    throw new Error('updateBooking must be implemented');
  }

  async cancelBooking(bookingId) {
    throw new Error('cancelBooking must be implemented');
  }

  async getBooking(bookingId) {
    throw new Error('getBooking must be implemented');
  }

  async listBookings(filters = {}) {
    throw new Error('listBookings must be implemented');
  }

  // Customer operations
  async getCustomer(customerId) {
    throw new Error('getCustomer must be implemented');
  }

  async createCustomer(customerData) {
    throw new Error('createCustomer must be implemented');
  }

  async searchCustomers(query) {
    throw new Error('searchCustomers must be implemented');
  }

  // Service catalog
  async getServices() {
    throw new Error('getServices must be implemented');
  }

  async getService(serviceId) {
    throw new Error('getService must be implemented');
  }

  // Staff operations
  async getStaff() {
    throw new Error('getStaff must be implemented');
  }

  // Connection validation
  async validateConnection() {
    throw new Error('validateConnection must be implemented');
  }

  // Normalize response format for LOLA
  normalizeBooking(booking) {
    return {
      id: booking.id,
      platform: this.config.platform,
      customer: {
        id: booking.customer?.id,
        name: booking.customer?.name,
        email: booking.customer?.email,
        phone: booking.customer?.phone
      },
      service: {
        id: booking.service?.id,
        name: booking.service?.name,
        duration: booking.service?.duration,
        price: booking.service?.price
      },
      staff: {
        id: booking.staff?.id,
        name: booking.staff?.name
      },
      dateTime: booking.dateTime,
      status: booking.status,
      notes: booking.notes,
      rawData: booking
    };
  }
}