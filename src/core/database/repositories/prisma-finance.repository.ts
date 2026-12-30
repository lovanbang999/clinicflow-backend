import { notificationText } from 'src/common/i18n/translate';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Invoice,
  InvoiceItem,
  InvoiceStatus,
  InvoiceType,
  NotificationChannel,
  NotificationType,
  PerformerType,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { sumBy } from 'src/common/utils/collection.util';
import { VisitStore } from 'src/core/visits/visit-store';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { TransactionClient } from '../interfaces/clinical.repository.interface';
import {
  AddInvoiceItemInput,
  CreateInvoiceInput,
  IFinanceRepository,
  InvoicePaid,
  PayInvoiceInput,
} from '../interfaces/finance.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  InvoiceDetailForPaymentResult,
  InvoiceDetailPostPaymentResult,
  InvoiceDetailResult,
  InvoiceWithBooking,
} from '../types/prisma-payload.types';
import { containsText, matchesSearch } from 'src/common/utils/search-text.util';
import { lockInvoice } from '../row-lock';
import { withLabItems } from '../old-orders';

@Injectable()
export class PrismaFinanceRepository implements IFinanceRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
  ) {}

  createInvoice(args: Prisma.InvoiceCreateArgs): Promise<Invoice> {
    return this.prisma.invoice.create(args);
  }
  deleteInvoice(args: Prisma.InvoiceDeleteArgs): Promise<Invoice> {
    return this.prisma.invoice.delete(args);
  }
  groupByInvoice(args: Prisma.InvoiceGroupByArgs): Promise<unknown[]> {
    return this.prisma.invoice.groupBy(args as never) as Promise<unknown[]>;
  }

  private async recalculateTotals(tx: TransactionClient, invoiceId: string) {
    const items = await tx.invoiceItem.findMany({ where: { invoiceId } });
    const subtotal = items.reduce(
      (sum, item) => sum + Number(item.unitPrice) * item.quantity,
      0,
    );

    const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
    const vatRate = Number(invoice?.vatRate ?? 0);
    const discountAmount = Number(invoice?.discountAmount ?? 0);

    const vatAmount = (subtotal - discountAmount) * (vatRate / 100);
    const totalAmount = subtotal - discountAmount + vatAmount;

    await tx.invoice.update({
      where: { id: invoiceId },
      data: {
        subtotal,
        vatAmount,
        taxAmount: vatAmount,
        totalAmount: totalAmount < 0 ? 0 : totalAmount,
      },
    });
  }

  async findInvoiceDetailById(id: string): Promise<InvoiceDetailResult | null> {
    return withLabItems(
      await this.prisma.invoice.findUnique({
        where: { id },
        include: {
          items: {
            orderBy: { sortOrder: 'asc' },
            include: {
              visitServiceOrder: {
                include: {
                  performer: true,
                  service: {
                    include: { category: true },
                  },
                },
              },
            },
          },
          payments: { orderBy: { paidAt: 'desc' } },
          booking: {
            include: {
              doctor: { select: { id: true, fullName: true } },
              patientProfile: {
                select: {
                  id: true,
                  fullName: true,
                  patientCode: true,
                  phone: true,
                },
              },
              service: { select: { id: true, name: true } },
              medicalRecord: true,
            },
          },
        },
      }),
    ) as unknown as InvoiceDetailResult | null;
  }

  async findInvoicesByBookingId(
    bookingId: string,
  ): Promise<InvoiceWithBooking[]> {
    const invoices = await this.prisma.invoice.findMany({
      where: { bookingId },
      include: {
        items: {
          orderBy: { sortOrder: 'asc' },
          include: {
            visitServiceOrder: {
              include: {
                performer: { select: { id: true, fullName: true } },
                service: {
                  include: { category: true },
                },
              },
            },
          },
        },
        payments: { orderBy: { paidAt: 'desc' } },
        booking: {
          include: {
            doctor: { select: { id: true, fullName: true } },
            patientProfile: {
              select: {
                id: true,
                fullName: true,
                patientCode: true,
                phone: true,
                insuranceNumber: true,
                dateOfBirth: true,
                gender: true,
              },
            },
            service: { select: { id: true, name: true } },
            queueRecord: true,
            medicalRecord: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return invoices.map(withLabItems) as unknown as InvoiceWithBooking[];
  }

  async findInvoicesPaginated(filter: {
    status?: InvoiceStatus;
    patientProfileId?: string;
    invoiceType?: InvoiceType;
    startDate?: Date;
    endDate?: Date;
    search?: string;
    skip: number;
    take: number;
  }): Promise<{ items: InvoiceWithBooking[]; total: number }> {
    const {
      status,
      patientProfileId,
      invoiceType,
      startDate,
      endDate,
      search,
      skip,
      take,
    } = filter;
    const where: Prisma.InvoiceWhereInput = {};
    if (status) where.status = status;
    if (patientProfileId) where.patientProfileId = patientProfileId;
    if (invoiceType) where.invoiceType = invoiceType;
    if (search) {
      where.OR = [
        { invoiceNumber: containsText(search) },
        { booking: { patientProfile: matchesSearch(search) } },
      ];
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) (where.createdAt as Prisma.DateTimeFilter).gte = startDate;
      if (endDate) (where.createdAt as Prisma.DateTimeFilter).lte = endDate;
    }

    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        include: {
          items: {
            take: 1,
            orderBy: { sortOrder: 'asc' },
            include: {
              visitServiceOrder: {
                include: {
                  performer: { select: { id: true, fullName: true } },
                  service: {
                    include: { category: true },
                  },
                },
              },
            },
          },
          booking: {
            include: {
              patientProfile: { select: { fullName: true, patientCode: true } },
              doctor: { select: { fullName: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return {
      items: items.map(withLabItems) as unknown as InvoiceWithBooking[],
      total,
    };
  }

  async findInvoicesForExport(filter: {
    status?: InvoiceStatus;
    patientProfileId?: string;
    invoiceType?: InvoiceType;
    startDate?: Date;
    endDate?: Date;
    search?: string;
  }): Promise<InvoiceWithBooking[]> {
    const {
      status,
      patientProfileId,
      invoiceType,
      startDate,
      endDate,
      search,
    } = filter;
    const where: Prisma.InvoiceWhereInput = {};
    if (status) where.status = status;
    if (patientProfileId) where.patientProfileId = patientProfileId;
    if (invoiceType) where.invoiceType = invoiceType;
    if (search) {
      where.OR = [
        { invoiceNumber: containsText(search) },
        { booking: { patientProfile: matchesSearch(search) } },
      ];
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) (where.createdAt as Prisma.DateTimeFilter).gte = startDate;
      if (endDate) (where.createdAt as Prisma.DateTimeFilter).lte = endDate;
    }

    return (await this.prisma.invoice.findMany({
      where,
      include: {
        booking: {
          include: {
            patientProfile: { select: { fullName: true, patientCode: true } },
          },
        },
        payments: {
          select: {
            amountPaid: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })) as unknown as InvoiceWithBooking[];
  }

  async createInvoiceTransaction(params: CreateInvoiceInput): Promise<Invoice> {
    const visitId = await this.store.visitIdOfBooking(params.bookingId);
    return visitId
      ? this.invoiceOfVisit(visitId, params)
      : this.createInvoiceBeforeArrival(params);
  }

  /**
   * The invoices of a visit follow its charges, so there is nothing to create:
   * extra lines become charges, and the open invoice of this type is the answer.
   */
  private invoiceOfVisit(
    visitId: string,
    { invoiceType, items = [], confirmedById }: CreateInvoiceInput,
  ): Promise<Invoice> {
    return this.prisma.$transaction(async (tx) => {
      const { state } = await this.store.read(tx, visitId);
      // The prescription already charges its medicines, at the catalogue price
      const isCharged =
        invoiceType === InvoiceType.PHARMACY &&
        state.charges.some((c) => c.kind === 'MEDICINE');
      for (const item of isCharged ? [] : items) {
        await this.addCharge(tx, visitId, item, confirmedById);
      }
      const invoice = await tx.invoice.findFirst({
        where: {
          visitId,
          status: { in: ['DRAFT', 'OPEN', 'ISSUED'] },
          // Extra lines always go to the invoice of services
          invoiceType:
            items.length > 0 && !isCharged ? InvoiceType.SERVICE : invoiceType,
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!invoice) {
        throw new ApiException(
          'BILLING.NOTHING_TO_PAY',
          'There is nothing to pay on this invoice',
          HttpStatus.CONFLICT,
        );
      }
      return invoice;
    });
  }

  private async addCharge(
    tx: TransactionClient,
    visitId: string,
    item: { itemName: string; unitPrice: number; quantity?: number },
    actorId: string | null = null,
  ): Promise<string> {
    const id = randomUUID();
    const quantity = item.quantity ?? 1;
    await this.store.move(
      tx,
      visitId,
      {
        type: 'ADD_CHARGE',
        charge: {
          id,
          kind: 'OTHER',
          refId: null,
          name: item.itemName,
          quantity,
          listPrice: Math.round(Number(item.unitPrice) * quantity),
        },
      },
      actorId,
    );
    return id;
  }

  /** The fee agreed with a booking. It becomes a charge when the patient comes. */
  private createInvoiceBeforeArrival(
    params: CreateInvoiceInput,
  ): Promise<Invoice> {
    const { bookingId, patientProfileId, invoiceType, invoiceNumber } = params;
    if (invoiceType !== InvoiceType.CONSULTATION) {
      throw new ApiException(
        'VISIT.NOT_ARRIVED',
        'The patient has not arrived yet',
        HttpStatus.CONFLICT,
      );
    }
    const { bookingService, servicePrice, items = [] } = params;
    const lines = [
      ...(bookingService
        ? [
            {
              serviceId: bookingService.id,
              itemName: bookingService.name,
              unitPrice: Number(servicePrice),
              quantity: 1,
            },
          ]
        : []),
      ...items,
    ].map((line, sortOrder) => {
      const quantity = line.quantity ?? 1;
      return {
        serviceId: line.serviceId,
        itemName: line.itemName,
        unitPrice: line.unitPrice,
        quantity,
        totalPrice: Number(line.unitPrice) * quantity,
        sortOrder,
      };
    });
    const total = sumBy(lines, (line) => line.totalPrice);
    return this.prisma.invoice.create({
      data: {
        bookingId,
        patientProfileId,
        invoiceType,
        invoiceNumber,
        notes: params.notes,
        subtotal: total,
        totalAmount: total,
        items: { create: lines },
      },
    });
  }

  async addInvoiceItemTransaction(params: {
    invoiceId: string;
    item: AddInvoiceItemInput;
    quantity: number;
    totalPrice: number;
  }): Promise<InvoiceItem> {
    return this.prisma.$transaction(async (tx) => {
      const { invoiceId, item, quantity, totalPrice } = params;
      const visitId = await this.visitOfInvoice(tx, invoiceId);
      if (visitId) {
        const chargeId = await this.addCharge(tx, visitId, item);
        return tx.invoiceItem.findFirstOrThrow({
          where: { charge: { id: chargeId } },
        });
      }
      await lockInvoice(tx, invoiceId);
      const newItem = await tx.invoiceItem.create({
        data: {
          invoiceId,
          serviceId: item.serviceId,
          itemName: item.itemName,
          unitPrice: item.unitPrice,
          quantity,
          totalPrice,
          sortOrder: item.sortOrder ?? 0,
          labOrderId: item.labOrderId,
          visitServiceOrderId: item.visitServiceOrderId,
        } as Prisma.InvoiceItemUncheckedCreateInput,
      });

      await this.recalculateTotals(tx, invoiceId);
      return newItem;
    });
  }

  async removeInvoiceItemTransaction(
    invoiceId: string,
    itemId: string,
  ): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      const visitId = await this.visitOfInvoice(tx, invoiceId);
      if (visitId) {
        const charge = await tx.chargeItem.findUnique({
          where: { invoiceItemId: itemId },
          select: { id: true },
        });
        if (!charge) this.refuseMissingLine();
        await this.store.move(
          tx,
          visitId,
          { type: 'DROP_CHARGE', chargeId: charge.id },
          null,
        );
        return;
      }
      await lockInvoice(tx, invoiceId);
      await tx.invoiceItem.delete({ where: { id: itemId } });
      await this.recalculateTotals(tx, invoiceId);
    });
  }

  private refuseMissingLine(): never {
    throw new ApiException(
      'BILLING.CHARGE_NOT_FOUND',
      'This line is not on the invoice',
      HttpStatus.NOT_FOUND,
    );
  }

  private async visitOfInvoice(
    tx: TransactionClient,
    invoiceId: string,
  ): Promise<string | null> {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      select: { visitId: true },
    });
    return invoice?.visitId ?? null;
  }

  /**
   * Pays what is open on an invoice, all of it or one order. Whoever pays before
   * check-in is at the clinic: the payment checks them in.
   */
  async payInvoiceTransaction({
    invoiceId,
    input,
    confirmedByUserId,
    technicians,
  }: PayInvoiceInput): Promise<InvoicePaid> {
    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      select: {
        visitId: true,
        booking: { select: { id: true, bookingDate: true } },
        patientProfileId: true,
      },
    });
    const arrived = !invoice.visitId;
    // Checked in for itself: when the fee turns out lower, for a follow-up, the
    // cashier sees the new amount instead of starting over
    const visitId =
      invoice.visitId ??
      (await this.arriveToPay(invoice.booking, confirmedByUserId));

    return this.prisma.$transaction(async (tx) => {
      await this.store.read(tx, visitId); // Two cashiers: the second waits here
      const open = await tx.chargeItem.findMany({
        where: {
          visitId,
          status: { in: ['UNPAID', 'OWED'] },
          invoiceItem: { invoiceId },
          ...(input.labOrderId && { refId: input.labOrderId }),
        },
      });
      if (open.length === 0) {
        throw new ApiException(
          MessageCodes.INVOICE_ALREADY_PAID,
          'Everything on this invoice is paid',
          HttpStatus.CONFLICT,
        );
      }
      const amount = sumBy(open, (charge) => charge.amount);
      if (Number(input.amountPaid) !== amount) {
        // Something was added or taken off since the cashier opened the invoice
        throw new ApiException(
          'BILLING.AMOUNT_CHANGED',
          `The amount to pay is ${amount}`,
          HttpStatus.CONFLICT,
          'The payment was not saved',
          { amount },
        );
      }
      await this.store.move(
        tx,
        visitId,
        { type: 'PAY', chargeIds: open.map((c) => c.id) },
        confirmedByUserId,
        {
          payment: {
            method: input.paymentMethod,
            transactionRef: input.transactionRef,
            note: input.notes,
          },
        },
      );

      const orders = await tx.visitServiceOrder.findMany({
        where: { id: { in: open.flatMap((c) => c.refId ?? []) } },
        select: { id: true, performerType: true },
      });
      const idsOf = (type: PerformerType) =>
        orders.filter((o) => o.performerType === type).map((o) => o.id);
      const labOrderIds = idsOf(PerformerType.TECHNICIAN);
      const { fullName: patientName, userId } =
        await tx.patientProfile.findUniqueOrThrow({
          where: { id: invoice.patientProfileId },
          select: { fullName: true, userId: true },
        });
      if (orders.length > 0) {
        const metadata = { invoiceId, bookingId: invoice.booking?.id ?? null };
        const inApp = {
          type: NotificationType.SYSTEM,
          channel: NotificationChannel.IN_APP,
          metadata,
        };
        await tx.notification.createMany({
          data: [
            ...(labOrderIds.length > 0 ? technicians : []).map(({ id }) => ({
              userId: id,
              ...notificationText('LAB_WORK_NEW', { patientName }),
              ...inApp,
            })),
            ...(userId
              ? [
                  {
                    userId,
                    ...notificationText('LAB_PAYMENT_CONFIRMED'),
                    ...inApp,
                  },
                ]
              : []),
          ],
        });
      }
      return {
        arrived,
        paidVsoIds: idsOf(PerformerType.DOCTOR),
        broadcastPayload:
          orders.length > 0 ? { labOrderIds, patientName, invoiceId } : null,
      };
    });
  }

  private async arriveToPay(
    booking: { id: string; bookingDate: Date } | null,
    actorId: string,
  ): Promise<string> {
    if (!booking || booking.bookingDate > getClinicTodayUtc()) {
      throw new ApiException(
        'VISIT.NOT_ARRIVED',
        'The appointment is on a later day',
        HttpStatus.CONFLICT,
      );
    }
    return this.store.transaction((tx) =>
      this.store.visitOfBooking(tx, booking.id, actorId),
    );
  }

  async deleteInvoiceById(id: string): Promise<Invoice> {
    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id },
    });
    if (invoice.visitId) {
      throw new ApiException(
        'BILLING.MADE_BY_VISIT',
        'The invoice follows the visit: take back the order instead',
        HttpStatus.CONFLICT,
      );
    }
    return this.prisma.invoice.delete({ where: { id } });
  }

  async findInvoiceById(id: string): Promise<Invoice | null> {
    return this.prisma.invoice.findUnique({
      where: { id },
    });
  }

  async findInvoiceDetailForPayment(
    id: string,
  ): Promise<InvoiceDetailForPaymentResult | null> {
    return (await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        payments: true,
        booking: {
          include: {
            patientProfile: { select: { fullName: true, userId: true } },
            medicalRecord: true,
          },
        },
      },
    })) as unknown as InvoiceDetailForPaymentResult | null;
  }

  async findInvoiceDetailPostPayment(
    id: string,
  ): Promise<InvoiceDetailPostPaymentResult | null> {
    return withLabItems(
      await this.prisma.invoice.findUnique({
        where: { id },
        include: {
          items: {
            include: {
              visitServiceOrder: {
                include: { performer: true, service: true },
              },
            },
          },
          payments: true,
          booking: {
            include: {
              patientProfile: {
                select: {
                  id: true,
                  userId: true,
                  fullName: true,
                  user: { select: { email: true } },
                },
              },
            },
          },
        },
      }),
    ) as unknown as InvoiceDetailPostPaymentResult | null;
  }

  async findPaidInvoicesForReport(filter: { gte?: Date; lte?: Date }): Promise<
    Array<{
      id: string;
      invoiceNumber: string;
      invoiceType: string;
      totalAmount: Prisma.Decimal | number;
      paidAt: Date | null;
      booking: {
        patientProfile: { fullName: string; patientCode: string } | null;
        doctor: { fullName: string } | null;
      } | null;
      payments: Array<{ paymentMethod: string }>;
    }>
  > {
    return (await this.prisma.invoice.findMany({
      where: {
        status: 'PAID',
        ...(filter.gte || filter.lte
          ? { paidAt: { gte: filter.gte, lte: filter.lte } }
          : {}),
      },
      include: {
        booking: {
          select: {
            patientProfile: { select: { fullName: true, patientCode: true } },
            doctor: { select: { fullName: true } },
          },
        },
        payments: { select: { paymentMethod: true } },
      },
      orderBy: { paidAt: 'desc' },
    })) as unknown as Array<{
      id: string;
      invoiceNumber: string;
      invoiceType: string;
      totalAmount: Prisma.Decimal | number;
      paidAt: Date | null;
      booking: {
        patientProfile: { fullName: string; patientCode: string } | null;
        doctor: { fullName: string } | null;
      } | null;
      payments: Array<{ paymentMethod: string }>;
    }>;
  }
}
