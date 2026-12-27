import { formatLongDate } from 'src/common/utils/date.util';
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
    patientName: booking.patientProfile?.fullName ?? 'Bệnh nhân',
    patientEmail,
    doctorName: booking.doctor?.fullName ?? 'Bác sĩ',
    serviceName: booking.service?.name ?? 'Tư vấn (Chưa xác định)',
    bookingDate: formatLongDate(booking.bookingDate),
    startTime: booking.startTime ?? '',
    endTime: booking.endTime ?? '',
    duration: booking.service?.durationMinutes ?? 0,
    status: booking.status,
    price: booking.service?.price ? Number(booking.service.price) : undefined,
  };
}
