import {
  BookingPriority,
  BookingSource,
  BookingStatus,
  Prisma,
  ServiceOrderStatus,
  StaffRole,
} from '@prisma/client';
import { Test } from '@nestjs/testing';
import { MessageCodes } from '../src/common/constants/message-codes.const';
import { ApiException } from '../src/common/exceptions/api.exception';
import { toSearchTerm } from '../src/common/utils/search-text.util';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { PrismaBookingRepository } from '../src/core/database/repositories/prisma-booking.repository';
import { PrismaFinanceRepository } from '../src/core/database/repositories/prisma-finance.repository';
import { PrismaProfileRepository } from '../src/core/database/repositories/prisma-profile.repository';
import { PrismaQueueRepository } from '../src/core/database/repositories/prisma-queue.repository';
import { PrismaVisitServiceOrderRepository } from '../src/core/database/repositories/prisma-visit-service-order.repository';
import { SequenceService } from '../src/core/database/sequence.service';

/**
 * What a mocked database cannot show: hand-written SQL, locks, search and
 * constraints. Makes its own doctor, patients and services, and removes them.
 */
const RUN = `pgtest${Date.now()}`;
const PATIENTS = 20;
const DAY = new Date('2031-03-03T00:00:00.000Z');

describe('PostgreSQL (e2e)', () => {
  let prisma: PrismaService;
  let bookings: PrismaBookingRepository;
  let queue: PrismaQueueRepository;
  let finance: PrismaFinanceRepository;
  let profiles: PrismaProfileRepository;
  let orders: PrismaVisitServiceOrderRepository;
  let sequence: SequenceService;
  let doctorId: string;
  let service: { id: string; name: string };
  let patientIds: string[];
  let bookingNumber = 0;

  const nextCode = () => `${RUN}-${++bookingNumber}`;

  const newBooking = (data: Partial<Prisma.BookingUncheckedCreateInput> = {}) =>
    prisma.booking.create({
      data: {
        patientProfileId: patientIds[0],
        doctorId,
        serviceId: service.id,
        bookingCode: nextCode(),
        bookingDate: DAY,
        status: BookingStatus.CONFIRMED,
        ...data,
      },
    });

  const codeOf = (error: Error) =>
    error instanceof ApiException
      ? (error.getResponse() as { messageCode: string }).messageCode
      : error.message;

  /** Runs everything at once; splits the results into successes and errors. */
  async function race<T>(tasks: (() => Promise<T>)[]) {
    const results = await Promise.allSettled(tasks.map((task) => task()));
    return {
      done: results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
      errors: results.flatMap((r) =>
        r.status === 'rejected' ? [r.reason as Error] : [],
      ),
    };
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        PrismaService,
        SequenceService,
        PrismaBookingRepository,
        PrismaQueueRepository,
        PrismaFinanceRepository,
        PrismaProfileRepository,
        PrismaVisitServiceOrderRepository,
      ],
    }).compile();
    prisma = module.get(PrismaService);
    sequence = module.get(SequenceService);
    bookings = module.get(PrismaBookingRepository);
    queue = module.get(PrismaQueueRepository);
    finance = module.get(PrismaFinanceRepository);
    profiles = module.get(PrismaProfileRepository);
    orders = module.get(PrismaVisitServiceOrderRepository);

    const doctor = await prisma.user.create({
      data: {
        email: `${RUN}@test.local`,
        password: 'x',
        accountType: 'STAFF',
        username: RUN,
        staffRoles: { create: { role: StaffRole.DOCTOR } },
        fullName: 'BS. Kiểm Thử',
      },
    });
    doctorId = doctor.id;
    service = await prisma.service.create({
      data: {
        name: `Khám ${RUN}`,
        serviceCode: RUN,
        durationMinutes: 30,
        price: 100000,
        tags: ['Tổng quát'],
      },
    });
    patientIds = await Promise.all(
      Array.from({ length: PATIENTS }, async (_, i) => {
        const { id } = await prisma.patientProfile.create({
          data: { fullName: `Bệnh nhân ${i}`, patientCode: `${RUN}-${i}` },
        });
        return id;
      }),
    );
  });

  afterEach(async () => {
    const mine = { bookingCode: { startsWith: RUN } };
    await prisma.payment.deleteMany({ where: { invoice: { booking: mine } } });
    await prisma.invoice.deleteMany({ where: { booking: mine } });
    await prisma.medicalRecord.deleteMany({ where: { booking: mine } });
    await prisma.booking.deleteMany({ where: mine });
  });

  afterAll(async () => {
    await prisma.sequenceCounter.deleteMany({
      where: { key: { startsWith: RUN } },
    });
    await prisma.patientProfile.deleteMany({
      where: { patientCode: { startsWith: RUN } },
    });
    await prisma.service.delete({ where: { id: service.id } });
    await prisma.user.delete({ where: { id: doctorId } });
    await prisma.$disconnect();
  });

  describe('20 requests at the same moment', () => {
    const place = {
      bookingDate: DAY,
      startTime: '09:00',
      endTime: '10:00',
      priority: BookingPriority.NORMAL,
      maxSlotsPerHour: 3,
      maxWalkIns: 5,
    };

    it.each<[string, (patientProfileId: string) => Promise<unknown>]>([
      [
        'online',
        (patientProfileId) =>
          bookings.createOnlinePreBookingTransaction({
            ...place,
            patientProfileId,
            doctorId,
            bookingCode: nextCode(),
            source: BookingSource.ONLINE,
          }),
      ],
      [
        'at the reception desk',
        (patientProfileId) =>
          bookings.createReceptionistBookingTransaction({
            ...place,
            patientProfileId,
            doctorId,
            bookingCode: nextCode(),
            source: BookingSource.PHONE,
            isPreBooked: true,
            createdById: doctorId,
          }),
      ],
      [
        'for a service without consultation',
        (patientProfileId) =>
          bookings.createDirectServiceBookingTransaction({
            ...place,
            patientProfileId,
            doctorId,
            bookingCode: nextCode(),
            isPreBooked: true,
            createdById: doctorId,
            services: [{ ...service, price: 1, performerType: 'DOCTOR' }],
          }),
      ],
    ])('fill exactly 3 places when booking %s', async (_, book) => {
      const { done, errors } = await race(
        patientIds.map((id) => () => book(id)),
      );

      expect(done).toHaveLength(3);
      expect(errors).toHaveLength(17);
      errors.forEach((error) =>
        expect(codeOf(error)).toBe(MessageCodes.BOOKING_INVALID_TIME),
      );
      const saved = await prisma.booking.count({
        where: { doctorId, bookingDate: DAY, startTime: '09:00' },
      });
      expect(saved).toBe(3);
    });

    it('fill exactly 5 walk-in places', async () => {
      const { done, errors } = await race(
        patientIds.map(
          (patientProfileId) => () =>
            bookings.createReceptionistBookingTransaction({
              ...place,
              patientProfileId,
              doctorId,
              bookingCode: nextCode(),
              source: BookingSource.WALK_IN,
              isPreBooked: false,
              createdById: doctorId,
            }),
        ),
      );
      expect(done).toHaveLength(5);
      errors.forEach((error) =>
        expect(codeOf(error)).toBe(MessageCodes.QUEUE_SLOT_FULL),
      );
    });

    it('get queue numbers 1 to 20, each once', async () => {
      const list = await Promise.all(patientIds.map(() => newBooking()));
      const { done, errors } = await race(
        list.map(
          ({ id }) =>
            () =>
              queue.checkInTransaction(
                id,
                doctorId,
                DAY,
                false,
                null,
                doctorId,
                0,
              ),
        ),
      );

      expect(errors).toEqual([]);
      expect(
        done.map((d) => d.queue.queuePosition).sort((a, b) => a - b),
      ).toEqual(patientIds.map((_, i) => i + 1));
    });

    it('pay one invoice only once', async () => {
      const booking = await newBooking();
      const invoice = await finance.createInvoiceTransaction({
        bookingId: booking.id,
        patientProfileId: booking.patientProfileId,
        invoiceType: 'CONSULTATION',
        invoiceNumber: nextCode(),
        servicePrice: 100000,
      } as Parameters<typeof finance.createInvoiceTransaction>[0]);

      const { done, errors } = await race(
        patientIds.map(() => () => pay(invoice.id, booking.id)),
      );

      expect(done).toHaveLength(1);
      errors.forEach((error) =>
        expect(codeOf(error)).toBe(MessageCodes.INVOICE_ALREADY_PAID),
      );
      expect(
        await prisma.payment.count({ where: { invoiceId: invoice.id } }),
      ).toBe(1);
    });

    it('pay 20 invoices, each with its own test number', async () => {
      const list = await Promise.all(
        patientIds.map(async () => {
          const { record, invoiceId, bookingId } = await newVisit(1);
          return {
            orderId: record.visitServiceOrders[0].id,
            invoiceId,
            bookingId,
          };
        }),
      );
      const { errors } = await race(
        list.map((v) => () => pay(v.invoiceId, v.bookingId)),
      );

      expect(errors).toEqual([]);
      const paid = await prisma.visitServiceOrder.findMany({
        where: { id: { in: list.map((v) => v.orderId) } },
      });
      expect(paid.every((o) => o.status === ServiceOrderStatus.PAID)).toBe(
        true,
      );
      expect(new Set(paid.map((o) => o.queueNumber)).size).toBe(PATIENTS);
    });

    it('count up a new number without gaps or repeats', async () => {
      const { done, errors } = await race(
        patientIds.map(() => () => sequence.generateNextSequence(`${RUN}-seq`)),
      );
      expect(errors).toEqual([]);
      expect(done.sort((a, b) => a - b)).toEqual(
        patientIds.map((_, i) => i + 1),
      );
    });

    it('add 20 items without losing one from the total', async () => {
      const { invoiceId } = await newVisit(1);
      const { errors } = await race(
        patientIds.map(
          () => () =>
            finance.addInvoiceItemTransaction({
              invoiceId,
              item: { itemName: 'Gạc', unitPrice: 1000 } as Parameters<
                typeof finance.addInvoiceItemTransaction
              >[0]['item'],
              quantity: 1,
              totalPrice: 1000,
            }),
        ),
      );
      expect(errors).toEqual([]);
      const { totalAmount } = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
      });
      expect(Number(totalAmount)).toBe(100000 + 20 * 1000);
    });

    it('move the visit on when all technicians finish together', async () => {
      const { record } = await newVisit(20);
      const { done, errors } = await race(
        record.visitServiceOrders.map(
          (order) => () =>
            orders.completeSpecialistExaminationTransaction(order.id, {}, {}),
        ),
      );
      expect(errors).toEqual([]);
      expect(done.filter((result) => result.advanced)).toHaveLength(1);
    });
  });

  it('keeps queue numbers unique when a patient leaves the queue', async () => {
    // 09:00 sits between two patients of 08:00
    const list: string[] = [];
    for (const startTime of ['08:00', '09:00', '08:00']) {
      const { id } = await newBooking({ startTime });
      await queue.checkInTransaction(
        id,
        doctorId,
        DAY,
        true,
        startTime,
        doctorId,
        60,
      );
      list.push(id);
    }

    await queue.removeFromQueueAndShiftTransaction(list[0]);

    const left = await prisma.bookingQueue.findMany({
      where: { doctorId, queueDate: DAY },
      orderBy: { queuePosition: 'asc' },
    });
    expect(
      left.map((q) => [q.bookingId, q.queuePosition, q.estimatedWaitMinutes]),
    ).toEqual([
      [list[1], 1, 60],
      [list[2], 2, 30],
    ]);
  });

  it('finds the highest patient code as a number and skips odd codes', async () => {
    const prefix = `${RUN}-H-`;
    await prisma.patientProfile.createMany({
      data: ['9999', '10000', 'old', '12x'].map((end) => ({
        fullName: 'Mã số',
        patientCode: prefix + end,
      })),
    });
    expect(await profiles.findHighestPatientCodeNumber(prefix)).toBe(10000);
    expect(await profiles.findHighestPatientCodeNumber(`${RUN}-none-`)).toBe(0);
  });

  it('lists bookings without a time after the others, newest first', async () => {
    await newBooking({ startTime: '08:00' });
    await newBooking({ startTime: null });
    const [list] = await bookings.findBookingsPaginated({
      doctorId,
    } as Parameters<typeof bookings.findBookingsPaginated>[0]);
    expect(list.map((b) => b.startTime)).toEqual(['08:00', null]);
  });

  describe('search', () => {
    it.each(['nguyen van an', 'NGUYỄN VĂN AN', 'văn an', '  Nguyễn  Văn An '])(
      'finds the same person for %p',
      async (search) => {
        await prisma.patientProfile.upsert({
          where: { patientCode: `${RUN}-S` },
          create: { fullName: 'Nguyễn Văn An', patientCode: `${RUN}-S` },
          update: {},
        });
        const [found] = await profiles.findPatientProfilesWithPagination({
          search,
          limit: 100,
        });
        expect(found.map((p) => p.patientCode)).toContain(`${RUN}-S`);
        expect(found[0]).not.toHaveProperty('searchText');
      },
    );

    it('follows a changed name', async () => {
      await prisma.patientProfile.update({
        where: { id: patientIds[0] },
        data: { fullName: 'Đặng Thị Ước' },
      });
      const [found] = await profiles.findPatientProfilesWithPagination({
        search: 'dang thi uoc',
        limit: 100,
      });
      expect(found.map((p) => p.id)).toContain(patientIds[0]);
    });

    it('prepares text the same way in TypeScript and in SQL', async () => {
      const samples = [
        'Đặng Thị Hường',
        'Đặng Thị Hường'.normalize('NFD'),
        'ĂÂÊÔƠƯ ăâêôơư ẰẲẴẮẶ ỲỶỸÝỴ đĐ',
        '  hai\t khoảng   trắng ',
        'BN-2026-0001',
        'a@b.vn',
        'Amoxicillin 500mg (viên)',
      ];
      for (const text of samples) {
        const [{ sql }] = await prisma.$queryRaw<
          { sql: string }[]
        >`SELECT to_search_text(${text}) AS sql`;
        expect(sql).toBe(toSearchTerm(text));
      }
    });
  });

  it('refuses an email or code that differs only in letter case', async () => {
    await expect(
      prisma.user.create({
        data: {
          email: `${RUN}@TEST.local`,
          password: 'x',
          fullName: 'Trùng',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      prisma.service.create({
        data: {
          name: 'Khác',
          serviceCode: RUN.toUpperCase(),
          durationMinutes: 1,
          price: 1,
          tags: [],
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  /** A visit with `count` unpaid services and one invoice of 100,000 for them. */
  async function newVisit(count: number) {
    const booking = await newBooking({ status: BookingStatus.IN_PROGRESS });
    const record = await prisma.medicalRecord.create({
      data: {
        bookingId: booking.id,
        patientProfileId: booking.patientProfileId,
        doctorId,
        visitStep: 'AWAITING_RESULTS',
        visitServiceOrders: {
          create: Array.from({ length: count }, () => ({
            serviceId: service.id,
            patientProfileId: booking.patientProfileId,
            bookingId: booking.id,
            orderedBy: doctorId,
          })),
        },
      },
      include: { visitServiceOrders: true },
    });
    const invoice = await prisma.invoice.create({
      data: {
        bookingId: booking.id,
        patientProfileId: booking.patientProfileId,
        invoiceType: 'SERVICE',
        invoiceNumber: nextCode(),
        subtotal: 100000,
        totalAmount: 100000,
        items: {
          create: {
            itemName: service.name,
            unitPrice: 100000,
            totalPrice: 100000,
            visitServiceOrderId: record.visitServiceOrders[0].id,
          },
        },
      },
    });
    return { record, bookingId: booking.id, invoiceId: invoice.id };
  }

  function pay(invoiceId: string, bookingId: string) {
    return prisma.invoice
      .findUniqueOrThrow({ where: { id: invoiceId } })
      .then(({ invoiceType }) =>
        finance.addPaymentTransaction({
          invoiceId,
          input: {
            amountPaid: 100000,
            paymentMethod: 'CASH',
          } as Parameters<typeof finance.addPaymentTransaction>[0]['input'],
          confirmedByUserId: doctorId,
          previouslyPaid: 0,
          invoiceTotal: 100000,
          shouldAutoFinalize: true,
          patientPaid: 100000,
          insuranceCovered: 0,
          invoiceType,
          invoiceBookingId: bookingId,
          currentBookingStatus: BookingStatus.IN_PROGRESS,
          technicians: [],
          generateQueueNumber: (prefix, tx) =>
            sequence.generateNextSequence(`${RUN}-${prefix}`, tx),
        }),
      );
  }
});
