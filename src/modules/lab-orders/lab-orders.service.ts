import {
  forwardRef,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  Gender,
  InvoiceStatus,
  LabOrder,
  LabOrderStatus,
  LabResult,
  StaffRole,
} from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_CLINICAL_REPOSITORY,
  IClinicalRepository,
} from 'src/core/database/interfaces/clinical.repository.interface';
import {
  I_LAB_ORDER_REPOSITORY,
  ILabOrderRepository,
} from 'src/core/database/interfaces/lab-order.repository.interface';
import {
  I_STAFF_REPOSITORY,
  IStaffRepository,
} from 'src/core/database/interfaces/staff.repository.interface';
import { redact } from 'src/common/permissions/data-classes';
import { permissionsBesidesDoctor } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { BillingService } from 'src/modules/billing/billing.service';
import { MedicalRecordsService } from 'src/modules/medical-records/medical-records.service';
import { CreateLabOrderDto } from './dto/create-lab-order.dto';
import { UploadLabResultDto } from './dto/upload-lab-result.dto';
import { LabOrdersGateway } from './lab-orders.gateway';
import { getSkip } from 'src/common/utils/pagination.util';
import { startOfClinicDay } from 'src/common/utils/date.util';

export interface InternalService {
  id: string;
  name: string;
  labFormType: string;
}

export interface InternalPatientProfile {
  fullName: string;
  patientCode: string | null;
  gender: Gender;
  dateOfBirth: Date | null;
}

export interface InternalBooking {
  id: string;
  bookingCode: string;
  doctorId: string;
  patientProfileId: string;
  doctor: { fullName: string };
  patientProfile: InternalPatientProfile;
}

export interface RawOrderWithRelations {
  id: string;
  bookingId: string;
  testName: string;
  testDescription?: string;
  serviceId?: string;
  status: LabOrderStatus;
  patientProfileId: string;
  service?: {
    id: string;
    name: string;
    labFormType: string;
  };
  booking?: {
    id: string;
    bookingCode: string;
    doctorId: string;
    patientProfileId: string;
    doctor: {
      fullName: string;
      doctorProfile?: {
        specialties: string[];
      };
    };
    patientProfile?: {
      fullName: string;
      patientCode: string | null;
      gender: Gender;
      dateOfBirth: Date | null;
    };
  };
  result?: {
    id: string;
    resultText?: string;
    resultFileUrl?: string;
    isAbnormal?: boolean;
    abnormalNote?: string;
    recordedBy: string;
    resultDate: Date;
  };
  medicalRecord?: {
    id: string;
    chiefComplaint?: string;
    clinicalFindings?: string;
    doctorNotes?: string;
    diagnosisName?: string;
    allergies?: string;
    bloodPressure?: string;
    heartRate?: number;
    temperature?: number;
    spO2?: number;
    weightKg?: number;
    heightCm?: number;
    bmi?: number;
  };
}

export interface InternalLabOrder extends LabOrder {
  result?: LabResult | null;
  service?: InternalService;
  booking?: InternalBooking;
  assignedTechnician?: {
    id: string;
    fullName: string;
    avatar: string | null;
  } | null;
  invoiceItem?: {
    invoice: {
      id: string;
      invoiceNumber: string;
      status: InvoiceStatus;
    };
  } | null;
}

@Injectable()
export class LabOrdersService {
  private readonly logger = new Logger(LabOrdersService.name);

  constructor(
    @Inject(I_CLINICAL_REPOSITORY)
    private readonly clinicalRepository: IClinicalRepository,
    @Inject(I_LAB_ORDER_REPOSITORY)
    private readonly labOrderRepository: ILabOrderRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_STAFF_REPOSITORY)
    private readonly staffRepository: IStaffRepository,
    private readonly labOrdersGateway: LabOrdersGateway,
    @Inject(forwardRef(() => BillingService))
    private readonly billingService: BillingService,
    private readonly medicalRecordsService: MedicalRecordsService,
    private readonly patientAccess: PatientAccessService,
  ) {}

  /**
   * Doctor create lab order

   * Lab order is created with status PENDING (isPaid = false).
   * Receptionist will create a LAB invoice to collect payment, backend automatically seeds items from PENDING orders.
   */
  async createOrder(user: AuthUser, dto: CreateLabOrderDto) {
    const booking = await this.bookingRepository.findBookingById(dto.bookingId);

    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.patientAccess.edit(user, booking, {
      entityType: 'LabOrder',
      entityId: dto.bookingId,
    });

    // Ensure medical record exists
    let medicalRecord =
      await this.clinicalRepository.findMedicalRecordByBookingId(dto.bookingId);

    if (!medicalRecord) {
      this.logger.log(
        `Medical record not found for booking: ${dto.bookingId}. Creating new one.`,
      );
      medicalRecord =
        await this.clinicalRepository.createMedicalRecordForBooking(
          dto.bookingId,
          booking.patientProfileId,
          booking.doctorId,
        );
    }

    const labOrder = await this.labOrderRepository.createLabOrderTransaction(
      dto.bookingId,
      booking.patientProfileId,
      booking.doctorId,
      medicalRecord.id,
      medicalRecord.visitStep ?? null,
      dto,
    );

    this.logger.log(
      `Lab order created successfully: ${labOrder.id} for booking: ${dto.bookingId}`,
    );

    // Automatically sync to draft invoice
    try {
      await this.billingService.syncLabInvoice(dto.bookingId);
      this.logger.log(
        `Successfully synced lab invoice for booking: ${dto.bookingId}`,
      );
    } catch (err) {
      this.logger.error(
        `Failed to sync lab invoice for booking ${dto.bookingId} after creating lab order`,
        err instanceof Error ? err.stack : String(err),
      );
    }

    return labOrder;
  }

  async getOrdersByBooking(bookingId: string, user: AuthUser) {
    const booking = await this.bookingRepository.findBookingById(bookingId);
    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        HttpStatus.NOT_FOUND,
      );
    }

    const orders = (await this.labOrderRepository.findLabOrdersByBookingId(
      bookingId,
    )) as unknown as InternalLabOrder[];

    return this.patientAccess.read(
      user,
      booking.patientProfileId,
      ['order.read', 'care.self'],
      { action: 'RECORD_VIEW', entityType: 'LabOrder', entityId: bookingId },
      orders,
    );
  }

  /**
   * Get PENDING lab orders for a booking not yet added to any invoice.
   * Used for receptionist to know when to create a LAB invoice.
   */
  async getPendingUnbilledOrders(bookingId: string, user: AuthUser) {
    const booking = await this.bookingRepository.findBookingById(bookingId);
    if (booking) {
      await this.patientAccess.check(
        user,
        booking.patientProfileId,
        ['order.read'],
        { action: 'RECORD_VIEW', entityType: 'LabOrder', entityId: bookingId },
      );
    }
    return this.labOrderRepository.findPendingLabOrdersForBilling(bookingId);
  }

  /** Doctors without another role that handles orders see only their own. */
  private visibleOrders<T extends { doctorId: string }>(
    orders: T[],
    user: AuthUser,
  ): T[] {
    return permissionsBesidesDoctor(user).includes('order.read')
      ? orders
      : orders.filter((order) => order.doctorId === user.id);
  }

  async getPendingOrders(user: AuthUser) {
    const rawOrders = this.visibleOrders(
      (await this.labOrderRepository.findPendingLabOrders()) as unknown as InternalLabOrder[],
      user,
    );

    const orders = rawOrders.map((order) => {
      const { booking, ...rest } = order;
      if (!booking) return rest;
      return {
        ...rest,
        booking: {
          bookingCode: booking.bookingCode,
          doctor: booking.doctor,
        },
        patientProfile: booking.patientProfile,
      };
    });

    return orders;
  }

  async getOrderById(id: string, user: AuthUser) {
    const rawOrder = (await this.labOrderRepository.findLabOrderWithRelations(
      id,
    )) as unknown as RawOrderWithRelations;

    if (!rawOrder) {
      throw new ApiException(
        MessageCodes.LAB_ORDER_NOT_FOUND,
        'Lab order not found',
        HttpStatus.NOT_FOUND,
      );
    }

    const permissions = await this.patientAccess.open(
      user,
      rawOrder.patientProfileId,
      ['order.read', 'care.self'],
      { action: 'RECORD_VIEW', entityType: 'LabOrder', entityId: id },
    );

    // Query recent 3 completed lab orders of same patient and test/service type
    const recentResults =
      await this.labOrderRepository.findRecentCompletedLabOrders(
        rawOrder.patientProfileId,
        rawOrder.id,
        rawOrder.testName,
        rawOrder.serviceId,
      );

    const { booking, ...rest } = rawOrder;
    const order = {
      ...rest,
      booking: booking
        ? {
            bookingCode: booking.bookingCode,
            doctor: {
              fullName: booking.doctor.fullName,
              specialties: booking.doctor.doctorProfile?.specialties || [],
            },
          }
        : undefined,
      patientProfile: booking?.patientProfile,
      recentResults,
    };

    return redact(order, permissions);
  }

  /**
   * Technician view list of lab orders that have been paid (PAID) and are ready to perform.
   *
   * Routing logic (3-tier):
   * 1. Hard assigned  → order.assignedTechnicianId === currentUser.id
   * 2. Auto-route     → order.assignedTechnicianId is null AND service.categoryId matches technician specializations
   * 3. Fallback       → order.assignedTechnicianId is null AND technician has no specializations at all
   */
  async getReadyToPerformOrders(user: AuthUser) {
    // Step 1: fetch technician's specialization category IDs
    let technicianCategoryIds: string[] = [];
    let hasSpecializations = false;

    const isTechnician = user.roles.includes(StaffRole.TECHNICIAN);
    if (isTechnician) {
      const specializations =
        await this.staffRepository.findTechnicianSpecializations(user.id);
      technicianCategoryIds = specializations.map((s) => s.categoryId);
      hasSpecializations = technicianCategoryIds.length > 0;
    }

    const rawOrders = this.visibleOrders(
      (await this.labOrderRepository.findReadyToPerformLabOrders(
        user.id,
        technicianCategoryIds,
        hasSpecializations,
        !isTechnician,
      )) as unknown as InternalLabOrder[],
      user,
    );

    const orders = rawOrders.map((order) => {
      const { booking, ...rest } = order;
      if (!booking) return rest;
      return {
        ...rest,
        booking: { bookingCode: booking.bookingCode, doctor: booking.doctor },
        patientProfile: booking.patientProfile,
      };
    });

    return orders;
  }

  async getTechnicianStats() {
    const startOfDay = startOfClinicDay();
    const endOfDay = new Date(startOfClinicDay(new Date(), 1).getTime() - 1);

    return this.labOrderRepository.getTechnicianStats(startOfDay, endOfDay);
  }

  async getTechnicianHistory(
    user: Express.User,
    query: {
      startDate?: string;
      endDate?: string;
      categoryId?: string;
      labFormType?: string;
      search?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = getSkip(page, limit);

    let startDate: Date | undefined;
    if (query.startDate) {
      startDate = new Date(query.startDate);
    }
    let endDate: Date | undefined;
    if (query.endDate) {
      endDate = new Date(query.endDate);
      endDate.setHours(23, 59, 59, 999);
    }

    const [rawOrders, total] =
      await this.labOrderRepository.findTechnicianHistoryPaginated({
        userId: user.id,
        isTechnician: true,
        startDate,
        endDate,
        categoryId: query.categoryId,
        labFormType: query.labFormType,
        search: query.search,
        skip,
        take: limit,
      });

    const items = rawOrders.map((order) => {
      const { booking, ...rest } = order;
      if (!booking) return rest;
      return {
        ...rest,
        booking: {
          bookingCode: booking.bookingCode,
          doctor: {
            fullName: booking.doctor.fullName,
            specialties: booking.doctor.doctorProfile?.specialties || [],
          },
        },
        patientProfile: booking.patientProfile,
      };
    });

    return {
      items,
      total,
      pages: Math.ceil(total / limit),
      page,
      limit,
    };
  }

  async addResult(user: AuthUser, labOrderId: string, dto: UploadLabResultDto) {
    const order =
      await this.labOrderRepository.findLabOrderWithRelations(labOrderId);

    if (!order) {
      throw new ApiException(
        MessageCodes.LAB_ORDER_NOT_FOUND,
        'Lab order not found',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.openForResult(order, user);

    const updatedOrder =
      await this.labOrderRepository.uploadLabResultTransaction(
        labOrderId,
        user.id,
        dto,
      );

    this.logger.log(
      `Result added for lab order: ${labOrderId} by user: ${user.id}`,
    );

    // Push real-time event to the doctor viewing this booking
    try {
      this.labOrdersGateway.broadcastLabResultCompleted(order.bookingId, {
        labOrderId,
        testName: order.testName,
      });
    } catch (err) {
      this.logger.warn(
        `Failed to broadcast lab result completed event: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // CRITICAL: Check if all orders are now done and advance MedicalRecord step
    try {
      await this.medicalRecordsService.checkAndAdvanceToResultsReady(
        order.medicalRecordId,
      );
    } catch (err) {
      this.logger.error(
        `Failed to check and advance medical record step to RESULTS_READY for record ${order.medicalRecordId}`,
        err instanceof Error ? err.stack : String(err),
      );
    }

    return updatedOrder;
  }

  async updateStatus(
    labOrderId: string,
    status: LabOrderStatus,
    user: AuthUser,
  ): Promise<LabOrder> {
    const order =
      await this.labOrderRepository.findLabOrderWithRelations(labOrderId);

    if (!order) {
      throw new ApiException(
        MessageCodes.LAB_ORDER_NOT_FOUND,
        'Lab order not found',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.openForResult(order, user);

    // Guard: Prevent proceeding to IN_PROGRESS if the order is still PENDING (unpaid)
    if (
      status === LabOrderStatus.IN_PROGRESS &&
      order.status === LabOrderStatus.PENDING
    ) {
      throw new ApiException(
        'LAB.ORDER_UNPAID',
        'Cannot perform a lab order that has not been paid.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    const updatedOrder = await this.labOrderRepository.updateLabOrderStatus(
      labOrderId,
      status,
    );

    this.logger.log(
      `Lab order ${labOrderId} status updated from ${order.status} to ${status}`,
    );

    if (status === LabOrderStatus.COMPLETED) {
      try {
        await this.medicalRecordsService.checkAndAdvanceToResultsReady(
          order.medicalRecordId,
        );
      } catch (err) {
        this.logger.error(
          `Failed to check and advance medical record step to RESULTS_READY for record ${order.medicalRecordId}`,
          err instanceof Error ? err.stack : String(err),
        );
      }
    }

    return updatedOrder;
  }

  private openForResult(
    order: { id: string; patientProfileId: string },
    user: AuthUser,
  ) {
    return this.patientAccess.open(
      user,
      order.patientProfileId,
      ['result.write'],
      { action: 'RECORD_EDIT', entityType: 'LabOrder', entityId: order.id },
    );
  }

  async deleteOrder(user: AuthUser, labOrderId: string) {
    const order =
      await this.labOrderRepository.findLabOrderForDeletion(labOrderId);

    if (!order) {
      throw new ApiException(
        MessageCodes.LAB_ORDER_NOT_FOUND,
        'Lab order not found',
        HttpStatus.NOT_FOUND,
      );
    }

    if (order.doctorId !== user.id) {
      throw new ApiException(
        MessageCodes.LAB_ORDER_DELETE_FORBIDDEN,
        'Only the assigned doctor can delete this order',
        HttpStatus.FORBIDDEN,
      );
    }

    if (order.status === LabOrderStatus.COMPLETED) {
      throw new ApiException(
        MessageCodes.LAB_ORDER_DELETE_COMPLETED,
        'Cannot delete a completed lab order',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Protection: Block deletion if already billed (Invoice is OPEN, PAID, ISSUED, etc.)
    // Only DRAFT invoices allow deletion of items.
    if (order.invoiceItem?.invoice) {
      const invStatus = order.invoiceItem.invoice.status;
      if (invStatus !== InvoiceStatus.DRAFT) {
        throw new ApiException(
          MessageCodes.LAB_ORDER_ALREADY_BILLED,
          'Cannot delete a lab order that has already been billed or paid. Contact receptionist.',
          HttpStatus.CONFLICT,
        );
      }
    }

    // Explicitly remove the invoice item BEFORE deleting the lab order
    // This ensures we clean up the billing side while the link is still active.
    if (order.invoiceItem) {
      try {
        await this.billingService.removeInvoiceItem(
          order.invoiceItem.invoiceId,
          order.invoiceItem.id,
        );
      } catch (err) {
        this.logger.error(
          `Failed to remove invoice item ${order.invoiceItem.id} for lab order ${labOrderId}`,
          err instanceof Error ? err.stack : String(err),
        );
      }
    }

    await this.labOrderRepository.deleteLabOrderById(labOrderId);

    this.logger.log(
      `Lab order deleted successfully: ${labOrderId} associated with booking: ${order.bookingId}`,
    );

    // Auto-sync after deletion to remove from draft invoice
    try {
      await this.billingService.syncLabInvoice(order.bookingId);
    } catch (err) {
      this.logger.error(
        `Failed to sync lab invoice for booking ${order.bookingId} after deleting lab order`,
        err instanceof Error ? err.stack : String(err),
      );
    }

    // CRITICAL: If this was the last pending/active order, advance medical record step
    try {
      await this.medicalRecordsService.checkAndAdvanceToResultsReady(
        order.medicalRecordId,
      );
    } catch (err) {
      this.logger.error(
        `Failed to check and advance medical record step to RESULTS_READY for record ${order.medicalRecordId}`,
        err instanceof Error ? err.stack : String(err),
      );
    }

    return null;
  }
}
