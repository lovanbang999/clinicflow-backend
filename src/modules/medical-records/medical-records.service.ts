import { coded } from 'src/common/exceptions/coded';
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  NotificationType,
  Prisma,
  ServiceOrderStatus,
  StaffRole,
  VisitStep,
} from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_ANALYTICS_REPOSITORY,
  IBookingAnalyticsRepository,
} from 'src/core/database/interfaces/booking-analytics.repository.interface';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_CLINICAL_REPOSITORY,
  IClinicalRepository,
} from 'src/core/database/interfaces/clinical.repository.interface';
import {
  I_MEDICINE_REPOSITORY,
  IMedicineRepository,
} from 'src/core/database/interfaces/medicine.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import {
  BookingDetail,
  MedicalRecordDetail,
} from 'src/core/database/types/prisma-payload.types';
import { BillingService } from 'src/modules/billing/billing.service';
import { redact } from 'src/common/permissions/data-classes';
import type { AuthUser } from 'src/common/types/express';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { AuditService } from 'src/modules/access/audit.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { QueueGateway } from 'src/modules/queue/queue.gateway';
import { CompleteSpecialistExamDto } from './dto/complete-specialist-exam.dto';
import { CreateMedicalRecordDto } from './dto/create-medical-record.dto';
import { CreatePrescriptionDto } from './dto/create-prescription.dto';
import { OrderServicesDto } from './dto/order-services.dto';
import { SaveDiagnosisDto } from './dto/save-diagnosis.dto';
import { SaveSymptomsDto } from './dto/save-symptoms.dto';
import { getSkip } from 'src/common/utils/pagination.util';
import { startOfClinicDay } from 'src/common/utils/date.util';

@Injectable()
export class MedicalRecordsService {
  private readonly logger = new Logger(MedicalRecordsService.name);

  constructor(
    @Inject(I_CLINICAL_REPOSITORY)
    private readonly clinicalRepository: IClinicalRepository,
    @Inject(I_MEDICINE_REPOSITORY)
    private readonly medicineRepository: IMedicineRepository,
    @Inject(I_VISIT_SERVICE_ORDER_REPOSITORY)
    private readonly visitServiceOrderRepository: IVisitServiceOrderRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_BOOKING_ANALYTICS_REPOSITORY)
    private readonly bookingAnalyticsRepository: IBookingAnalyticsRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    private readonly notificationsService: NotificationsService,
    @Inject(forwardRef(() => BillingService))
    private readonly billingService: BillingService,
    private readonly queueGateway: QueueGateway,
    private readonly patientAccess: PatientAccessService,
    private readonly auditService: AuditService,
  ) {}

  // PRIVATE HELPERS
  /** The visit, when this person is its doctor. Logs the edit. */
  private async openForEdit(
    bookingId: string,
    user: AuthUser,
  ): Promise<BookingDetail> {
    const booking = await this.bookingRepository.findBookingById(bookingId);
    if (!booking)
      throw new NotFoundException(
        coded('BOOKING.NOT_FOUND', 'Booking not found'),
      );
    await this.patientAccess.edit(user, booking, {
      entityType: 'MedicalRecord',
      entityId: bookingId,
    });
    return booking;
  }

  private handlePostAdvanceNotifications(record: MedicalRecordDetail) {
    if (record && record.booking?.doctorId) {
      this.notificationsService
        .createInAppNotification({
          userId: record.booking.doctorId,
          code: 'RESULTS_READY_DOCTOR',
          params: { patientName: record.booking.patientProfile?.fullName },
          type: NotificationType.LAB_RESULT_READY,
          metadata: {
            bookingId: record.bookingId,
            recordId: record.id,
          },
        })
        .catch((err) =>
          this.logger.error(
            'Failed to send lab result notification to doctor',
            err instanceof Error ? err.stack : String(err),
          ),
        );

      // Broadcast queue update so doctor's dashboard refreshes
      this.queueGateway.broadcastQueueUpdate(
        record.booking.doctorId,
        'UPDATE',
        {
          bookingId: record.bookingId,
          visitStep: VisitStep.RESULTS_READY,
        },
      );

      // Notify Patient
      if (record.booking?.patientProfile?.userId) {
        this.notificationsService
          .createInAppNotification({
            userId: record.booking.patientProfile.userId,
            code: 'RESULTS_READY_PATIENT',
            type: NotificationType.LAB_RESULT_READY,
            metadata: { bookingId: record.bookingId },
          })
          .catch((err) =>
            this.logger.error(
              'Failed to send lab result notification to patient',
              err instanceof Error ? err.stack : String(err),
            ),
          );
      }
    }
  }

  // Save Symptoms
  async saveSymptoms(bookingId: string, dto: SaveSymptomsDto, user: AuthUser) {
    const booking = await this.openForEdit(bookingId, user);

    return this.clinicalRepository.saveSymptomsTransaction(
      bookingId,
      user.id,
      booking.patientProfileId,
      dto,
    );
  }

  // Order Services
  async orderServices(
    bookingId: string,
    dto: OrderServicesDto,
    user: AuthUser,
  ) {
    const booking = await this.openForEdit(bookingId, user);

    const serviceIds = dto.items.map((i) => i.serviceId);

    // Validate services exist and load doctorServices associations
    const servicesWithDoctors =
      await this.clinicalRepository.findActiveServicesWithDoctors(serviceIds);
    if (servicesWithDoctors.length !== serviceIds.length) {
      throw new BadRequestException(
        coded(
          'SERVICE.NOT_FOUND',
          'One or more service IDs are invalid or inactive',
        ),
      );
    }

    const result = await this.clinicalRepository.orderServicesTransaction(
      bookingId,
      user.id,
      booking,
      servicesWithDoctors,
      dto.items,
    );

    // Auto-sync to draft invoice
    await this.billingService.syncLabInvoice(bookingId);

    // Notify the cashiers and the patient
    await this.notificationsService.notifyRole({
      role: StaffRole.CASHIER,
      code: 'ORDERS_TO_BILL',
      params: { patientName: booking.patientProfile?.fullName },
      type: NotificationType.SYSTEM,
      metadata: { bookingId },
    });

    if (booking.patientProfile?.userId) {
      await this.notificationsService.createInAppNotification({
        userId: booking.patientProfile.userId,
        code: 'ORDERS_TO_PAY',
        type: NotificationType.SYSTEM,
        metadata: { bookingId },
      });
    }

    return result;
  }

  // Remove a Service Order (only if PENDING)
  async removeServiceOrder(bookingId: string, orderId: string, user: AuthUser) {
    await this.openForEdit(bookingId, user);

    const order =
      await this.visitServiceOrderRepository.findVisitServiceOrderById(orderId);
    if (!order || order.bookingId !== bookingId)
      throw new NotFoundException(
        coded('EMR.ORDER_NOT_FOUND', 'Service order not found'),
      );
    if (order.status !== ServiceOrderStatus.PENDING)
      throw new ConflictException(
        coded(
          'EMR.ORDER_STARTED',
          'Cannot remove a service order that is already in progress',
        ),
      );

    await this.visitServiceOrderRepository.deleteVisitServiceOrderById(orderId);

    // Auto-sync after removal
    await this.billingService.syncLabInvoice(bookingId);

    return null;
  }

  // GET Results — composite response for B4
  async getVisitResults(bookingId: string, user: AuthUser) {
    const booking = await this.bookingRepository.findBookingById(bookingId);
    if (!booking)
      throw new NotFoundException(
        coded('BOOKING.NOT_FOUND', 'Booking not found'),
      );

    await this.patientAccess.open(
      user,
      booking.patientProfileId,
      ['emr.read'],
      {
        action: 'RECORD_VIEW',
        entityType: 'MedicalRecord',
        entityId: bookingId,
      },
    );
    const record =
      await this.clinicalRepository.findMedicalRecordDetailByBookingId(
        bookingId,
      );

    if (!record) {
      // In early stages of an exam, the record might not exist yet. Return null.
      return null;
    }

    return record;
  }

  // Save Diagnosis
  async saveDiagnosis(
    bookingId: string,
    dto: SaveDiagnosisDto,
    user: AuthUser,
  ) {
    await this.openForEdit(bookingId, user);

    const record =
      await this.clinicalRepository.findMedicalRecordDetailByBookingId(
        bookingId,
        {},
      );
    if (!record)
      throw new NotFoundException(
        coded(
          'EMR.SYMPTOMS_FIRST',
          'Medical record not found. Complete B1 first.',
        ),
      );

    // Guard: can only diagnose when results are ready OR there are no service orders
    const orderCount =
      await this.visitServiceOrderRepository.countVisitServiceOrdersByMedicalRecordId(
        record.id,
      );
    const allowedSteps: VisitStep[] = [
      VisitStep.RESULTS_READY,
      VisitStep.DIAGNOSED,
    ];
    if (orderCount > 0 && !allowedSteps.includes(record.visitStep)) {
      throw new BadRequestException(
        coded(
          'EMR.RESULTS_FIRST',
          `Cannot save diagnosis: visit step is "${record.visitStep}". All service orders must be completed first.`,
        ),
      );
    }

    const updated = await this.clinicalRepository.saveDiagnosis(record.id, dto);

    return updated;
  }

  // Save Prescription
  async savePrescription(
    bookingId: string,
    dto: CreatePrescriptionDto,
    user: AuthUser,
  ) {
    const booking = await this.openForEdit(bookingId, user);

    const record =
      await this.clinicalRepository.findMedicalRecordDetailByBookingId(
        bookingId,
        {},
      );
    if (!record)
      throw new NotFoundException(
        coded(
          'EMR.CONCLUSION_FIRST',
          'Medical record not found. Complete B4 first.',
        ),
      );
    if (
      record.visitStep !== VisitStep.DIAGNOSED &&
      record.visitStep !== VisitStep.PRESCRIBED &&
      record.visitStep !== VisitStep.COMPLETED
    ) {
      throw new BadRequestException(
        coded(
          'EMR.CONCLUSION_FIRST',
          `Cannot prescribe: visit step is "${record.visitStep}". Finalize diagnosis (B4) first.`,
        ),
      );
    }

    const updatedRecord =
      await this.clinicalRepository.savePrescriptionTransaction(
        bookingId,
        user.id,
        record.id,
        booking.patientProfileId,
        booking.status,
        dto,
      );

    // Send post-visit email (non-blocking)
    if (updatedRecord) {
      this.sendPostVisitEmailSafe(updatedRecord, dto).catch((err) =>
        this.logger.error('Post-visit email failed', err),
      );

      // Tell the pharmacy, and the cash desk that bills the medicine
      for (const role of [StaffRole.PHARMACIST, StaffRole.CASHIER]) {
        await this.notificationsService.notifyRole({
          role,
          code: 'PRESCRIPTION_NEW',
          params: {
            patientName: updatedRecord.booking?.patientProfile?.fullName,
          },
          type: NotificationType.SYSTEM,
          metadata: { bookingId: updatedRecord.bookingId },
        });
      }
    }

    return updatedRecord;
  }

  private async sendPostVisitEmailSafe(
    record: { bookingId: string; diagnosisName?: string | null },
    dto: CreatePrescriptionDto,
  ) {
    const booking = await this.bookingRepository.findBookingForPostVisitEmail(
      record.bookingId,
    );
    if (!booking?.patientProfile?.user?.email) return;

    await this.notificationsService.sendPostVisitEmail({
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
      status: booking.status as string,
      diagnosisName: record.diagnosisName ?? undefined,
      hasPrescription: dto.items.length > 0,
    });
  }

  // LEGACY: Kept for compatibility — delegates to step engine
  async upsertMedicalRecord(dto: CreateMedicalRecordDto, user: AuthUser) {
    // Route to step engine based on what data is present
    if (
      dto.prescriptionItems &&
      dto.prescriptionItems.length > 0 &&
      dto.diagnosisCode
    ) {
      await this.saveSymptoms(
        dto.bookingId,
        {
          chiefComplaint: dto.chiefComplaint,
          clinicalFindings: dto.clinicalFindings,
          doctorNotes: dto.doctorNotes,
        },
        user,
      );
      await this.saveDiagnosis(
        dto.bookingId,
        {
          diagnosisCode: dto.diagnosisCode,
          diagnosisName: dto.diagnosisName,
          treatmentPlan: dto.treatmentPlan,
          followUpDate: dto.followUpDate,
          followUpNote: dto.followUpNote,
        },
        user,
      );
      return this.savePrescription(
        dto.bookingId,
        {
          notes: undefined,
          items: dto.prescriptionItems.map((i) => ({
            visitServiceOrderId: undefined, // Legacy flow does not support linking
            medicineName: i.medicineName,
            dosage: i.dosage,
            frequency: i.frequency,
            durationDays: i.durationDays,
            quantity: i.quantity,
            unit: i.unit,
            instructions: i.instructions,
            medicineId: i.medicineId,
            unitPrice: i.unitPrice,
          })),
        },
        user,
      );
    }

    return this.saveSymptoms(
      dto.bookingId,
      {
        chiefComplaint: dto.chiefComplaint,
        clinicalFindings: dto.clinicalFindings,
        doctorNotes: dto.doctorNotes,
      },
      user,
    );
  }

  // ICD-10 Search
  async searchICD10(query: string) {
    return this.clinicalRepository.searchICD10(query);
  }

  // Medicine Search
  async searchMedicines(query: string) {
    return this.medicineRepository.searchMedicines(query);
  }

  // Patient History
  async getPatientHistory(
    patientProfileId: string,
    page: number,
    limit: number,
    user: AuthUser,
  ) {
    const patientProfile =
      await this.profileRepository.findPatientProfileById(patientProfileId);
    if (!patientProfile)
      throw new ApiException(
        MessageCodes.PATIENT_NOT_FOUND,
        'Patient not found',
        404,
      );
    await this.patientAccess.open(
      user,
      patientProfileId,
      ['emr.read', 'care.self'],
      { action: 'RECORD_VIEW', entityType: 'PatientHistory' },
    );

    const skip = getSkip(page, limit);
    const [visits, total] = await this.clinicalRepository.findPatientHistory(
      patientProfileId,
      skip,
      limit,
    );

    return {
      patientProfile: {
        id: patientProfile.id,
        patientCode: patientProfile.patientCode,
        fullName: patientProfile.fullName,
        dateOfBirth: patientProfile.dateOfBirth,
        gender: patientProfile.gender,
        phone: patientProfile.phone,
        bloodType: patientProfile.bloodType,
        allergies: patientProfile.allergies,
        chronicConditions: patientProfile.chronicConditions,
      },
      items: visits,
      visits: visits,
      total,
      page,
      limit,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // Auto-advance MedicalRecord step (called by VisitServiceOrdersService)
  async checkAndAdvanceToResultsReady(medicalRecordId: string) {
    const result =
      await this.visitServiceOrderRepository.checkAndAdvanceToResultsReadyTransaction(
        medicalRecordId,
      );
    if (result.advanced && result.record) {
      this.handlePostAdvanceNotifications(result.record);
    }
  }

  // Patient my-visits (self-service)
  async getMyVisits(user: AuthUser, page: number, limit: number) {
    const patientProfile =
      await this.profileRepository.findPatientProfileByUserId(user.id);
    if (!patientProfile)
      throw new NotFoundException(
        coded('PATIENT.NOT_FOUND', 'Patient profile not found'),
      );

    return this.getPatientHistory(patientProfile.id, page, limit, user);
  }

  // Patient visit stats
  async getPatientStats(userId: string) {
    const patientProfile =
      await this.profileRepository.findPatientProfileByUserId(userId);
    if (!patientProfile)
      throw new NotFoundException(
        coded('PATIENT.NOT_FOUND', 'Patient profile not found'),
      );

    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    const [clinicalStats, activeBookings] = await Promise.all([
      this.clinicalRepository.getPatientClinicalStats(
        patientProfile.id,
        startOfYear,
      ),
      this.bookingRepository.countActiveBookingsForPatient(patientProfile.id),
    ]);

    return {
      totalVisits: clinicalStats.totalVisits,
      visitsThisYear: clinicalStats.visitsThisYear,
      activeBookings,
      abnormalResults: clinicalStats.abnormalResults,
    };
  }

  // Doctor stats
  async getDoctorStats(doctorId: string) {
    const startOfToday = startOfClinicDay();
    const endOfToday = startOfClinicDay(new Date(), 1);

    const [bookingStats, clinicalStats] = await Promise.all([
      this.bookingAnalyticsRepository.getDoctorBookingStats(
        doctorId,
        startOfToday,
        endOfToday,
      ),
      this.clinicalRepository.getDoctorClinicalStats(doctorId, startOfToday),
    ]);

    return {
      patientsSeenToday: bookingStats.patientsSeenToday,
      totalPatientsSeen: bookingStats.totalPatientsSeen,
      pendingActive: bookingStats.pendingActive,
      abnormalResultsToday:
        clinicalStats.abnormalLabsToday + clinicalStats.abnormalVsoToday,
    };
  }

  // B8 — Fulfill Prescription (BN mua thuốc tại phòng khám)
  async fulfillPrescription(
    bookingId: string,
    user: AuthUser,
    pharmacyInvoiceId?: string,
  ) {
    const record =
      await this.clinicalRepository.findMedicalRecordDetailByBookingId(
        bookingId,
        { prescription: true },
      );
    if (!record) {
      throw new NotFoundException(
        coded('EMR.NOT_FOUND', 'Medical record not found'),
      );
    }
    const prescription = record.prescription;
    if (!prescription) {
      throw new NotFoundException(
        coded(
          'PRESCRIPTION.NOT_FOUND',
          'Prescription not found. Doctor has not issued a prescription yet.',
        ),
      );
    }
    if (prescription.isFulfilledInternally === true) {
      throw new BadRequestException(
        coded(
          'PRESCRIPTION.ALREADY_FULFILLED',
          'Prescription is already fulfilled internally.',
        ),
      );
    }

    await this.auditService.record(user, {
      action: 'RECORD_EDIT',
      entityType: 'Prescription',
      entityId: prescription.id,
      patientProfileId: record.patientProfileId,
    });
    return this.clinicalRepository.fulfillPrescriptionTransaction(
      prescription.id,
      pharmacyInvoiceId,
    );
  }

  /** What a pharmacist needs to hand out medicine: no diagnosis, no history. */
  async getPrescription(bookingId: string, user: AuthUser) {
    const booking = await this.bookingRepository.findBookingById(bookingId);
    if (!booking)
      throw new NotFoundException(
        coded('BOOKING.NOT_FOUND', 'Booking not found'),
      );
    const permissions = await this.patientAccess.open(
      user,
      booking.patientProfileId,
      ['prescription.read'],
      {
        action: 'RECORD_VIEW',
        entityType: 'Prescription',
        entityId: bookingId,
      },
    );
    const patient = await this.profileRepository.findPatientProfileById(
      booking.patientProfileId,
    );
    return redact(
      {
        bookingCode: booking.bookingCode,
        doctor: booking.doctor,
        patientProfile: {
          id: booking.patientProfileId,
          patientCode: patient?.patientCode,
          fullName: patient?.fullName,
          dateOfBirth: patient?.dateOfBirth,
          allergies: patient?.allergies,
        },
        prescription: booking.medicalRecord?.prescription ?? null,
      },
      permissions,
    );
  }

  /** Printing happens in the browser; this leaves the trace of it. */
  async logPrint(bookingId: string, user: AuthUser): Promise<null> {
    const booking = await this.bookingRepository.findBookingById(bookingId);
    if (!booking)
      throw new NotFoundException(
        coded('BOOKING.NOT_FOUND', 'Booking not found'),
      );
    await this.patientAccess.open(
      user,
      booking.patientProfileId,
      ['emr.read', 'prescription.read', 'result.read', 'care.self'],
      {
        action: 'RECORD_PRINT',
        entityType: 'MedicalRecord',
        entityId: bookingId,
      },
    );
    return null;
  }

  // Specialist Examination Actions
  async startSpecialistExamination(vsoId: string, user: AuthUser) {
    const vso =
      await this.visitServiceOrderRepository.findVisitServiceOrderById(vsoId);
    if (!vso)
      throw new NotFoundException(
        coded('EMR.ORDER_NOT_FOUND', 'Service order not found'),
      );

    await this.patientAccess.edit(
      user,
      {
        doctorId: vso.performedBy ?? '',
        patientProfileId: vso.patientProfileId,
      },
      { entityType: 'VisitServiceOrder', entityId: vsoId },
    );

    if (vso.status !== ServiceOrderStatus.PAID) {
      throw new BadRequestException(
        coded(
          'EMR.ORDER_UNPAID',
          'Service must be paid before starting examination',
        ),
      );
    }

    let prevBookingStatus: string | undefined;
    if (vso.bookingId) {
      const currentBooking = await this.bookingRepository.findBookingById(
        vso.bookingId,
      );
      prevBookingStatus = currentBooking?.status;
    }

    return this.visitServiceOrderRepository.startSpecialistExaminationTransaction(
      vsoId,
      vso.bookingId,
      user.id,
      prevBookingStatus,
    );
  }

  async completeSpecialistExamination(
    vsoId: string,
    user: AuthUser,
    dto: CompleteSpecialistExamDto,
  ) {
    const vso =
      await this.visitServiceOrderRepository.findVisitServiceOrderById(vsoId);
    if (!vso)
      throw new NotFoundException(
        coded('EMR.ORDER_NOT_FOUND', 'Service order not found'),
      );

    await this.patientAccess.edit(
      user,
      {
        doctorId: vso.performedBy ?? '',
        patientProfileId: vso.patientProfileId,
      },
      { entityType: 'VisitServiceOrder', entityId: vsoId },
    );

    const validStatuses: string[] = [
      ServiceOrderStatus.PAID,
      ServiceOrderStatus.IN_PROGRESS,
    ];
    if (!validStatuses.includes(vso.status)) {
      throw new BadRequestException(
        coded(
          'EMR.ORDER_NOT_STARTED',
          'Invalid order status for recording results',
        ),
      );
    }

    const result =
      await this.visitServiceOrderRepository.completeSpecialistExaminationTransaction(
        vsoId,
        {
          ...dto,
          findings: dto.findings as Prisma.InputJsonValue,
        },
      );

    if (result.advanced && result.record) {
      this.handlePostAdvanceNotifications(result.record);
    }

    return result.updatedVso;
  }
}
