import { BookingWithRelations } from 'src/core/database/types/prisma-payload.types';
import { BookingEmailData } from '../notifications.service';

/** Email fields shared by every booking notification. */
export function buildBookingEmailData(
  booking: BookingWithRelations,
  patientEmail: string,
): BookingEmailData {
  return {
    bookingId: booking.id,
    patientId: booking.patientProfile?.userId ?? undefined,
    patientName: booking.patientProfile?.fullName ?? '',
    patientEmail,
    doctorName: booking.doctor?.fullName,
    serviceName: booking.service?.name,
    serviceId: booking.serviceId,
    bookingDate: booking.bookingDate,
    startTime: booking.startTime,
    endTime: booking.endTime,
    duration: booking.service?.durationMinutes ?? 0,
    status: booking.status,
  };
}
