import { BillingService } from './billing.service';

describe('BillingService', () => {
  const finance = { createFeeInvoice: jest.fn() };
  const bookings = { findBookingForInvoiceCreation: jest.fn() };
  const sequence = { generateNextSequence: jest.fn().mockResolvedValue(7) };
  const service = new BillingService(
    finance as never,
    bookings as never,
    sequence as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('writes the fee of the booked service on a numbered invoice', async () => {
    bookings.findBookingForInvoiceCreation.mockResolvedValue({
      patientProfileId: 'patient-1',
      service: { id: 'service-1', name: 'Consultation', price: '150000' },
    });

    await service.createFeeInvoice('booking-1', 'By phone');

    expect(finance.createFeeInvoice).toHaveBeenCalledWith({
      bookingId: 'booking-1',
      patientProfileId: 'patient-1',
      invoiceNumber: expect.stringMatching(/^INV-\d{8}-0*7$/) as string,
      notes: 'By phone',
      service: { id: 'service-1', name: 'Consultation', price: 150000 },
    });
  });

  it('refuses a booking that does not exist', async () => {
    bookings.findBookingForInvoiceCreation.mockResolvedValue(null);
    await expect(service.createFeeInvoice('unknown')).rejects.toMatchObject({
      status: 404,
      response: { messageCode: 'BOOKING.NOT_FOUND' },
    });
    expect(finance.createFeeInvoice).not.toHaveBeenCalled();
  });
});
