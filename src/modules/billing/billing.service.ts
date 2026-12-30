import {
  forwardRef,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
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
  I_FINANCE_REPOSITORY,
  IFinanceRepository,
  InvoiceDetailForPaymentResult,
  InvoiceDetailPostPaymentResult,
  InvoiceDetailResult,
  InvoiceWithBooking,
} from 'src/core/database/interfaces/finance.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import {
  AddInvoiceItemDto,
  ConfirmPaymentDto,
  CreateInvoiceDto,
} from './dto/billing.dto';

import {
  AccountType,
  Invoice,
  InvoiceStatus,
  InvoiceType,
} from '@prisma/client';
import { formatSequenceCode } from 'src/common/utils/code.util';
import {
  getClinicCompactDateString,
  getClinicTodayUtc,
} from 'src/common/utils/date.util';
import { getSkip } from 'src/common/utils/pagination.util';
import {
  I_LAB_ORDER_REPOSITORY,
  ILabOrderRepository,
} from 'src/core/database/interfaces/lab-order.repository.interface';
import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import { SequenceService } from 'src/core/database/sequence.service';
import { LabOrdersGateway } from 'src/modules/lab-orders/lab-orders.gateway';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { QueueGateway } from 'src/modules/queue/queue.gateway';

@Injectable()
export class BillingService {
  constructor(
    @Inject(I_FINANCE_REPOSITORY)
    private readonly financeRepository: IFinanceRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    @Inject(I_CLINICAL_REPOSITORY)
    private readonly clinicalRepository: IClinicalRepository,
    @Inject(I_VISIT_SERVICE_ORDER_REPOSITORY)
    private readonly visitServiceOrderRepository: IVisitServiceOrderRepository,
    @Inject(I_LAB_ORDER_REPOSITORY)
    private readonly labOrderRepository: ILabOrderRepository,
    private readonly notificationsService: NotificationsService,
    @Inject(forwardRef(() => LabOrdersGateway))
    private readonly labOrdersGateway: LabOrdersGateway,
    private readonly queueGateway: QueueGateway,
    private readonly sequenceService: SequenceService,
  ) {}

  private readonly logger = new Logger(BillingService.name);

  /** Patients reach only their own invoices; staff need invoice.read, which the guard checks. */
  private async validateInvoiceAccess(
    patientProfileId: string,
    user?: Express.User,
  ) {
    if (user?.accountType !== AccountType.PATIENT) return;

    const profile = await this.profileRepository.findPatientProfileByUserId(
      user.id,
    );
    if (profile?.id !== patientProfileId) {
      throw new ApiException(
        MessageCodes.BOOKING_ACCESS_FORBIDDEN,
        'You can only access your own invoices',
        HttpStatus.FORBIDDEN,
      );
    }
  }

  // Invoice CRUD

  /**
   * The open invoice of one type: consultation, services or pharmacy. Once the
   * patient arrived it follows the charges of the visit; before that, the cashier
   * can prepare the one for the consultation.
   */
  async createInvoice(
    dto: CreateInvoiceDto,
    confirmedById?: string,
  ): Promise<Invoice> {
    const booking = await this.bookingRepository.findBookingForInvoiceCreation(
      dto.bookingId,
    );

    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        HttpStatus.NOT_FOUND,
      );
    }

    const invoiceType = dto.invoiceType ?? InvoiceType.CONSULTATION;
    const servicePrice = booking.service?.price ?? 0;

    // Guard: PHARMACY invoice can only be created on the same day as the booking
    if (invoiceType === InvoiceType.PHARMACY) {
      const todayUTC = getClinicTodayUtc();
      // bookingDate is stored as UTC midnight of the Vietnam local date
      const bookingDayUTC = new Date(
        Date.UTC(
          new Date(booking.bookingDate).getUTCFullYear(),
          new Date(booking.bookingDate).getUTCMonth(),
          new Date(booking.bookingDate).getUTCDate(),
        ),
      );
      if (bookingDayUTC.getTime() !== todayUTC.getTime()) {
        throw new ApiException(
          'BILLING.PHARMACY_INVOICE_EXPIRED',
          'Invoice PHARMACY can only be created on the same day as the booking. Please ask the patient to buy medicine outside.',
          HttpStatus.CONFLICT,
        );
      }
      // Guard: must have a COMPLETED booking to issue PHARMACY invoice
      if (booking.status !== 'COMPLETED') {
        throw new ApiException(
          'BILLING.PHARMACY_REQUIRES_COMPLETED',
          'Invoice PHARMACY can only be created after the doctor completes the examination (booking COMPLETED).',
          HttpStatus.CONFLICT,
        );
      }
    }

    // Generate invoice number: INV-YYYYMMDD-XXXX
    const dateStr = getClinicCompactDateString();
    const prefix = `INV-${dateStr}-`;
    const count = await this.sequenceService.generateNextSequence(prefix);
    const invoiceNumber = formatSequenceCode(prefix, count);

    const invoice = await this.financeRepository.createInvoiceTransaction({
      bookingId: dto.bookingId,
      patientProfileId: booking.patientProfileId,
      invoiceType,
      invoiceNumber,
      notes: dto.notes,
      servicePrice: Number(servicePrice),
      bookingService: booking.service
        ? { id: booking.service.id, name: booking.service.name }
        : null,
      items: dto.items,
      confirmedById,
    });

    // With its items and payments, like every other endpoint for one invoice
    return this.getInvoiceById(invoice.id);
  }

  async deleteInvoice(id: string) {
    const invoice = await this.financeRepository.findInvoiceById(id);
    if (!invoice) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_FOUND,
        'Invoice not found',
        HttpStatus.NOT_FOUND,
      );
    }
    if (invoice.status !== InvoiceStatus.DRAFT) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_DRAFT,
        'Only DRAFT invoices can be deleted.',
        HttpStatus.CONFLICT,
      );
    }

    await this.financeRepository.deleteInvoiceById(id);
    return null;
  }

  /** Something to pay was added or taken back: open cash desks load it again. */
  announceCharges(bookingId: string): void {
    this.labOrdersGateway.broadcastBillingRefresh(bookingId);
  }

  /**
   * List all invoices for a booking (multiple invoices per booking).
   */
  async listInvoicesByBooking(
    bookingId: string,
    currentUser?: Express.User,
  ): Promise<InvoiceWithBooking[]> {
    const booking =
      await this.bookingRepository.findBookingPatientProfileId(bookingId);
    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.validateInvoiceAccess(booking.patientProfileId, currentUser);

    const invoices: InvoiceWithBooking[] =
      await this.financeRepository.findInvoicesByBookingId(bookingId);

    return invoices;
  }

  // Get invoice by invoice ID.
  async getInvoiceById(
    id: string,
    currentUser?: Express.User,
  ): Promise<InvoiceDetailResult> {
    const invoice: InvoiceDetailResult | null =
      await this.financeRepository.findInvoiceDetailById(id);

    if (!invoice) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_FOUND,
        'Invoice not found',
        HttpStatus.NOT_FOUND,
      );
    }

    await this.validateInvoiceAccess(invoice.patientProfileId, currentUser);

    return invoice;
  }

  /**
   * List invoices with optional filters (status, patientProfileId, invoiceType, date range).
   */
  async listInvoices(params: {
    status?: InvoiceStatus;
    patientProfileId?: string;
    invoiceType?: InvoiceType;
    startDate?: string;
    endDate?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: InvoiceWithBooking[];
    total: number;
    page: number;
    limit: number;
  }> {
    const {
      status,
      patientProfileId,
      invoiceType,
      startDate,
      endDate,
      search,
      page = 1,
      limit = 20,
    } = params;
    const skip = getSkip(page, limit);

    const { items, total }: { items: InvoiceWithBooking[]; total: number } =
      await this.financeRepository.findInvoicesPaginated({
        status,
        patientProfileId,
        invoiceType,
        startDate: startDate ? new Date(startDate) : undefined,
        endDate: endDate ? new Date(endDate) : undefined,
        search,
        skip,
        take: limit,
      });

    return {
      items,
      total,
      page,
      limit,
    };
  }

  /**
   * Get PENDING lab orders of a booking that are not yet added to any invoice.
   * Used by receptionist to know if they need to create a LAB invoice.
   */
  async getPendingLabOrdersForBilling(bookingId: string) {
    const orders =
      await this.labOrderRepository.findPendingLabOrdersForBilling(bookingId);

    return orders;
  }

  // Invoice Items

  /**
   * Add an extra line item to a DRAFT invoice (e.g. additional services).
   */
  async addInvoiceItem(invoiceId: string, dto: AddInvoiceItemDto) {
    const invoice = await this.financeRepository.findInvoiceById(invoiceId);
    if (!invoice) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_FOUND,
        'Invoice not found',
        HttpStatus.NOT_FOUND,
      );
    }
    if (
      invoice.status !== InvoiceStatus.DRAFT &&
      invoice.status !== InvoiceStatus.OPEN
    ) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_DRAFT,
        'Can only add items to DRAFT or OPEN invoice',
        HttpStatus.CONFLICT,
      );
    }

    const quantity = dto.quantity ?? 1;
    const totalPrice = dto.unitPrice * quantity;

    const item = await this.financeRepository.addInvoiceItemTransaction({
      invoiceId,
      item: dto,
      quantity,
      totalPrice,
    });

    return item;
  }

  /**
   * Remove a line item from a DRAFT invoice.
   */
  async removeInvoiceItem(invoiceId: string, itemId: string) {
    const invoice = await this.financeRepository.findInvoiceById(invoiceId);
    if (!invoice) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_FOUND,
        'Invoice not found',
        HttpStatus.NOT_FOUND,
      );
    }
    if (
      invoice.status !== InvoiceStatus.DRAFT &&
      invoice.status !== InvoiceStatus.OPEN
    ) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_DRAFT,
        'Can only remove items from DRAFT or OPEN invoice',
        HttpStatus.CONFLICT,
      );
    }

    await this.financeRepository.removeInvoiceItemTransaction(
      invoiceId,
      itemId,
    );

    return null;
  }

  // Payment Confirmation

  /** Pays what is open on an invoice. See payInvoiceTransaction. */
  async addPayment(
    invoiceId: string,
    dto: ConfirmPaymentDto,
    confirmedByUserId: string,
  ): Promise<InvoiceDetailPostPaymentResult | null> {
    const invoice: InvoiceDetailForPaymentResult | null =
      await this.financeRepository.findInvoiceDetailForPayment(invoiceId);

    if (!invoice) {
      throw new ApiException(
        MessageCodes.INVOICE_NOT_FOUND,
        'Invoice not found',
        HttpStatus.NOT_FOUND,
      );
    }

    if (invoice.status === InvoiceStatus.PAID) {
      throw new ApiException(
        MessageCodes.INVOICE_ALREADY_PAID,
        'Invoice is already finalized and PAID',
        HttpStatus.CONFLICT,
      );
    }

    if (
      invoice.status === InvoiceStatus.CANCELLED ||
      invoice.status === InvoiceStatus.REFUNDED
    ) {
      throw new ApiException(
        MessageCodes.PAYMENT_FAILED,
        'Cannot add payment to a cancelled or refunded invoice',
        HttpStatus.FORBIDDEN,
      );
    }

    const { arrived, paidVsoIds, broadcastPayload } =
      await this.financeRepository.payInvoiceTransaction({
        invoiceId,
        input: dto,
        confirmedByUserId,
        technicians: await this.bookingRepository.findTechnicians(),
      });

    // The doctor may call the patient from now on
    if (invoice.invoiceType === InvoiceType.CONSULTATION && invoice.booking) {
      this.queueGateway.broadcastQueueUpdate(
        invoice.booking.doctorId,
        arrived ? 'CHECK_IN' : 'UPDATE',
        { bookingId: invoice.booking.id },
      );
    }

    // Broadcast WebSocket event AFTER transaction successfully commits
    if (broadcastPayload) {
      this.labOrdersGateway.broadcastNewLabOrder(broadcastPayload);
    }

    // Broadcast queue updates to each specialist doctor who has a PAID VSO
    if (paidVsoIds.length > 0) {
      const uniqueDoctorIds =
        await this.visitServiceOrderRepository.findPaidVsoPerformers(
          paidVsoIds,
        );

      for (const docId of uniqueDoctorIds) {
        this.queueGateway.broadcastQueueUpdate(docId, 'CHECK_IN', {
          source: 'specialist_referral',
          invoiceId,
        });
      }
    }

    const updated: InvoiceDetailPostPaymentResult | null =
      await this.financeRepository.findInvoiceDetailPostPayment(invoiceId);

    // Send invoice email if finalized
    if (
      updated?.status === InvoiceStatus.PAID &&
      updated?.booking?.patientProfile?.user?.email
    ) {
      this.notificationsService
        .sendInvoiceEmail({
          patientId: updated.booking.patientProfile.userId ?? undefined,
          patientName: updated.booking.patientProfile.fullName,
          patientEmail: updated.booking.patientProfile.user.email,
          invoiceNumber: updated.invoiceNumber,
          invoiceId: updated.id,
          invoiceDate: updated.createdAt,
          invoiceType: updated.invoiceType,
          totalAmount: Number(updated.totalAmount),
        })
        .catch((err) =>
          this.logger.error(
            'Failed to send invoice email',
            err instanceof Error ? err.stack : String(err),
          ),
        );
    }

    return updated;
  }

  /**
   * List invoices for the logged-in patient.
   */
  async listMyInvoices(
    userId: string,
    params: {
      status?: InvoiceStatus;
      page?: number;
      limit?: number;
    },
  ) {
    const patientProfile =
      await this.profileRepository.findPatientProfileByUserId(userId);

    if (!patientProfile) {
      // If user has no patient profile, return empty list
      return {
        invoices: [],
        pagination: {
          total: 0,
          page: params.page ?? 1,
          limit: params.limit ?? 10,
          totalPages: 0,
        },
      };
    }

    return this.listInvoices({
      ...params,
      patientProfileId: patientProfile.id,
    });
  }

  /** The medicines of a prescription, with nothing else of the medical record. */
  async getMedicinesToBill(bookingId: string) {
    const record =
      await this.clinicalRepository.findMedicalRecordDetailByBookingId(
        bookingId,
        {
          prescription: {
            include: { items: { orderBy: { sortOrder: 'asc' } } },
          },
        },
      );
    const prescribed = record?.prescription;
    return {
      isFulfilled: prescribed?.isFulfilledInternally === true,
      medicines: (prescribed?.items ?? []).map((item) => ({
        id: item.id,
        medicineId: item.medicineId,
        medicineName: item.medicineName,
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unitPrice,
      })),
    };
  }
}
