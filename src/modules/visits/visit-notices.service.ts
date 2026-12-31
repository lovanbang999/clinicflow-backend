import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DiscountRequest,
  MedicineQuestion,
  NotificationType,
  StaffRole,
} from '@prisma/client';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import { isForPatient } from 'src/core/patients/result-rules';
import { FamilyService } from 'src/modules/access/family.service';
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
    private readonly family: FamilyService,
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

  discountAsked(request: DiscountRequest): Promise<void> {
    return this.quietly(async () => {
      const { visitId, requestedById, percent } = request;
      const names = await this.reader.names([requestedById]);
      await this.notifications.notifyRole({
        role: StaffRole.OWNER,
        code: 'DISCOUNT_REQUESTED',
        params: {
          staffName: names.get(requestedById) ?? '',
          patientName: await this.patientName(visitId),
          percent,
        },
        type: NotificationType.SYSTEM,
        metadata: { discountRequestId: request.id },
      });
    });
  }

  discountDecided(request: DiscountRequest): Promise<void> {
    return this.quietly(async () => {
      const { visitId, percent } = request;
      await this.notifications.createInAppNotification({
        userId: request.requestedById,
        code:
          request.status === 'APPROVED'
            ? 'DISCOUNT_APPROVED'
            : 'DISCOUNT_REFUSED',
        params: { patientName: await this.patientName(visitId), percent },
        type: NotificationType.SYSTEM,
        metadata: { visitId, desk: 'cashier' },
      });
    });
  }

  medicineQuestion(question: MedicineQuestion): Promise<void> {
    return this.quietly(async () => {
      const { visitId, medicineName } = question;
      const visit = await this.reader.people(visitId);
      await this.notifications.createInAppNotification({
        userId: visit!.doctorId,
        code: 'MEDICINE_QUESTION',
        params: {
          patientName: await this.patientName(visitId),
          medicineName,
          question: question.question,
        },
        type: NotificationType.SYSTEM,
        metadata: { visitId },
      });
    });
  }

  medicineAnswered(question: MedicineQuestion): Promise<void> {
    return this.quietly(async () => {
      const { visitId, medicineName } = question;
      await this.notifications.createInAppNotification({
        userId: question.askedById,
        code: 'MEDICINE_ANSWERED',
        params: {
          patientName: await this.patientName(visitId),
          medicineName,
          answer: question.answer ?? '',
        },
        type: NotificationType.SYSTEM,
        metadata: { visitId, desk: 'pharmacy' },
      });
    });
  }

  private async patientName(visitId: string): Promise<string> {
    const visit = await this.reader.signed(visitId);
    return visit?.patientProfile.fullName ?? '';
  }

  /** What was done stays done, whether or not anybody could be told. */
  private async quietly(send: () => Promise<void>): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.error(
        'A notice was not sent',
        error instanceof Error ? error.stack : String(error),
      );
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

    await this.tellFamily(
      visit,
      visitId,
      hasPrescription ? 'PRESCRIPTION_READY' : 'VISIT_FINISHED',
    );
    const booking = bookingId
      ? await this.bookingRepository.findBookingForPostVisitEmail(bookingId)
      : null;
    if (!booking?.patientProfile?.user?.email) return;
    await this.notifications.sendPostVisitEmail({
      bookingId: booking.bookingCode ?? booking.id,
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

  /** A result that came, or was explained, after the record was signed. */
  resultForPatient(orderId: string): Promise<void> {
    return this.quietly(async () => {
      const order = await this.reader.visitOfOrder(orderId);
      const visit = order?.visitId && (await this.reader.signed(order.visitId));
      if (!order?.visitId || !visit || !visit.medicalRecord?.signedAt) return;
      if (!isForPatient(order, visit.medicalRecord.signedAt)) return;
      await this.tellFamily(visit, order.visitId, 'RESULT_NEW');
    });
  }

  /** Everybody whose account may open this record. No disease in the text. */
  private async tellFamily(
    visit: {
      visitDate: Date;
      patientProfileId: string;
      patientProfile: { fullName: string };
    },
    visitId: string,
    code: 'PRESCRIPTION_READY' | 'VISIT_FINISHED' | 'RESULT_NEW',
  ): Promise<void> {
    for (const userId of await this.family.accountsOf(visit.patientProfileId)) {
      await this.notifications.createInAppNotification({
        userId,
        code,
        params: {
          patientName: visit.patientProfile.fullName,
          date: visit.visitDate.toISOString(),
        },
        type: NotificationType.SYSTEM,
        metadata: { visitId },
      });
    }
  }
}
