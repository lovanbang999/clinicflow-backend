import { Inject, Injectable, Logger } from '@nestjs/common';
import { NotificationType, StaffRole } from '@prisma/client';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import { VisitStore } from 'src/core/visits/visit-store';
import { VisitReader } from 'src/core/visits/visit-reader';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { QueueGateway } from 'src/modules/queue/queue.gateway';

/** Who has to hear about it when a visit moves on. A failure here stops nothing. */
@Injectable()
export class VisitNoticesService {
  private readonly logger = new Logger(VisitNoticesService.name);

  constructor(
    private readonly reader: VisitReader,
    private readonly store: VisitStore,
    private readonly notifications: NotificationsService,
    private readonly queueGateway: QueueGateway,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
  ) {}

  /** Open waiting lists load again. Only the visit is named, not the patient. */
  moved(visitId: string, doctorIds: string[]): void {
    for (const doctorId of new Set(doctorIds)) {
      this.queueGateway.broadcastQueueUpdate(doctorId, 'UPDATE', { visitId });
    }
  }

  /** For the screens that still work with appointments. */
  async signedBooking(bookingId: string): Promise<void> {
    const visitId = await this.store.visitIdOfBooking(bookingId);
    if (visitId) await this.signed(visitId);
  }

  async signed(visitId: string): Promise<void> {
    try {
      await this.tellAboutSigning(visitId);
    } catch (error) {
      this.logger.error(
        `Notices after signing visit ${visitId} failed`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async tellAboutSigning(visitId: string): Promise<void> {
    const visit = await this.reader.signed(visitId);
    if (!visit) return;
    const { bookingId, patientProfile, medicalRecord } = visit;
    const hasPrescription = !!medicalRecord?.prescription;
    if (hasPrescription) {
      for (const role of [StaffRole.PHARMACIST, StaffRole.CASHIER]) {
        await this.notifications.notifyRole({
          role,
          code: 'PRESCRIPTION_NEW',
          params: { patientName: patientProfile.fullName },
          type: NotificationType.SYSTEM,
          metadata: { visitId, bookingId },
        });
      }
    }

    const booking = bookingId
      ? await this.bookingRepository.findBookingForPostVisitEmail(bookingId)
      : null;
    if (!booking?.patientProfile?.user?.email) return;
    await this.notifications.sendPostVisitEmail({
      bookingId: booking.bookingCode ?? booking.id,
      patientId: booking.patientProfile.userId ?? undefined,
      patientName: booking.patientProfile.fullName,
      patientEmail: booking.patientProfile.user.email,
      doctorName: booking.doctor.fullName,
      serviceName: booking.service?.name,
      serviceId: booking.serviceId,
      bookingDate: booking.bookingDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      duration: booking.service?.durationMinutes ?? 0,
      status: booking.status,
      diagnosisName: medicalRecord?.diagnosisName ?? undefined,
      hasPrescription,
    });
  }
}
