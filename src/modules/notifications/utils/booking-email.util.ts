import { BookingWithRelations } from 'src/core/database/types/prisma-payload.types';
import { BookingEmailData } from '../notifications.service';

/** The account that hears about a booking: of the patient, or of a relative. */
export const accountOf = ({
  patientProfile,
  source,
  bookedBy,
}: Pick<BookingWithRelations, 'source' | 'bookedBy'> & {
  patientProfile?: { userId: string | null } | null;
}): string | undefined =>
  patientProfile?.userId ??
  (source === 'ONLINE' ? (bookedBy ?? undefined) : undefined);

/** Email fields shared by every booking notification. */
export function buildBookingEmailData(
  booking: BookingWithRelations,
  patientEmail?: string | null,
): BookingEmailData {
  return {
    bookingId: booking.id,
    patientId: accountOf(booking),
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
