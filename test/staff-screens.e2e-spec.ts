import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AccountType, StaffRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AppModule } from '../src/app.module';
import { getClinicDateString } from '../src/common/utils/date.util';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/core/filters/http-exception.filter';
import { PrismaExceptionFilter } from '../src/core/filters/prisma-exception.filter';
import { ValidationPipe } from '../src/core/pipes/validation.pipe';
import { TokenService } from '../src/modules/auth/services/token.service';
import { MailService } from '../src/modules/notifications/mail.service';
import { OrderWorkService } from '../src/modules/visits/order-work.service';
import { removePatients } from './remove-patients';

/**
 * A day in the clinic as the screens of Phase 6 see it: over HTTP, each step by
 * the role that does it. Needs the demo data of the seed.
 */
const RUN = `staff${Date.now()}`;
const DAY_MS = 86_400_000;
const dayFromNow = (days: number) =>
  getClinicDateString(new Date(Date.now() + days * DAY_MS));

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface Order {
  id: string;
  progress: string;
  serviceName: string;
}
interface Charge {
  id: string;
  kind: string;
  status: string;
  amount: number;
}
interface Visit {
  id: string;
  code: string;
  station: string;
  status: string;
  orders: Order[];
  charges: Charge[];
  receipts: { id: string; number: string }[];
  medicalRecord: { version: number };
  patientProfileId: string;
}

describe('Staff screens (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const tokens = {} as Record<StaffRole | 'PATIENT', string>;
  const users = {} as Record<StaffRole, string>;
  let patientCount = 0;

  /** The data of a good answer, or the code of a refusal. */
  const call = async <T = Record<string, unknown>>(
    role: StaffRole | 'PATIENT',
    method: Method,
    path: string,
    body?: object,
  ): Promise<T> => {
    const res = await request(app.getHttpServer())
      [method](path)
      .set('Authorization', `Bearer ${tokens[role]}`)
      .send(body);
    const answer = res.body as { data?: T; messageCode?: string };
    if (res.status >= 400) {
      return (answer.messageCode ?? JSON.stringify(res.body)) as T;
    }
    return (answer.data ?? res.text) as T;
  };

  const newPatient = (more: object = {}) =>
    call<{ id: string }>('RECEPTIONIST', 'post', '/patients', {
      fullName: `Nguyễn Thị Thử ${RUN} ${++patientCount}`,
      dateOfBirth: `1990-01-${String(patientCount).padStart(2, '0')}`,
      gender: 'FEMALE',
      ...more,
    }).then(async (patient) => {
      if (patient.id) {
        // The code marks what to remove afterwards
        await prisma.patientProfile.update({
          where: { id: patient.id },
          data: { patientCode: `${RUN}-${patientCount}` },
        });
      }
      return patient;
    });

  const serviceId = async (name: string) =>
    (
      await prisma.service.findFirstOrThrow({
        where: { name: { startsWith: name } },
      })
    ).id;

  const unpaid = (visit: Visit) =>
    visit.charges.filter((c) => c.status === 'UNPAID');
  /** Everything that is open, as the cashier sees it. */
  const pay = async ({ id }: Pick<Visit, 'id'>, more: object = {}) => {
    const charges = unpaid(
      await call<Visit>('CASHIER', 'get', `/visits/${id}`),
    );
    const answer = await call<{ visit: Visit } | string>(
      'CASHIER',
      'post',
      `/visits/${id}/receipts`,
      {
        chargeIds: charges.map((c) => c.id),
        amount: charges.reduce((sum, c) => sum + c.amount, 0),
        method: 'BANK_TRANSFER',
        ...more,
      },
    );
    return typeof answer === 'string' ? answer : answer.visit;
  };
  const arrive = (patientProfileId: string, more: object = {}) =>
    call<Visit>('RECEPTIONIST', 'post', '/visits', {
      patientProfileId,
      doctorId: users.DOCTOR,
      ...more,
    });
  /** With the doctor, who has seen the patient. */
  const inTheRoom = async () => {
    const { id } = await newPatient();
    const visit = await arrive(id, { urgent: true });
    return call<Visit>('DOCTOR', 'post', `/visits/${visit.id}/take`);
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () => ({
          totalHits: 1,
          timeToExpire: 0,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(MailService)
      .useValue(
        new Proxy(
          {},
          {
            get: (_, name) =>
              name === 'then' ? undefined : () => Promise.resolve(true),
          },
        ),
      )
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    app.useGlobalFilters(
      new HttpExceptionFilter(),
      new PrismaExceptionFilter(),
    );
    await app.init();
    prisma = app.get(PrismaService);
    const tokenService = app.get(TokenService, { strict: false });
    const sign = async (id: string, accountType: AccountType) =>
      (await tokenService.generateTokenPair({ id, email: id, accountType }))
        .accessToken;
    for (const role of Object.values(StaffRole)) {
      const { id } = await prisma.user.create({
        data: {
          email: `${RUN}-${role}@test.local`.toLowerCase(),
          username: `${RUN}-${role}`.toLowerCase(),
          password: 'x',
          fullName: role,
          isVerified: true,
          isActive: true,
          accountType: 'STAFF',
          staffRoles: { create: { role } },
          ...(role === 'DOCTOR' && {
            doctorProfile: {
              create: {
                consultationFee: 200_000,
                specialties: ['Nội khoa'],
                qualifications: [],
              },
            },
            workingHours: {
              create: (
                [
                  'MONDAY',
                  'TUESDAY',
                  'WEDNESDAY',
                  'THURSDAY',
                  'FRIDAY',
                  'SATURDAY',
                  'SUNDAY',
                ] as const
              ).map((dayOfWeek) => ({
                dayOfWeek,
                startTime: '08:00',
                endTime: '17:00',
              })),
            },
          }),
        },
      });
      users[role] = id;
      tokens[role] = await sign(id, AccountType.STAFF);
    }
    const patient = await prisma.user.create({
      data: {
        email: `${RUN}-patient@test.local`,
        password: 'x',
        fullName: 'Người đặt trước',
        isVerified: true,
        isActive: true,
        patientProfile: {
          create: {
            fullName: 'Người đặt trước',
            patientCode: `${RUN}-online`,
            dateOfBirth: new Date('1988-08-08'),
          },
        },
      },
    });
    tokens.PATIENT = await sign(patient.id, AccountType.PATIENT);
  }, 60_000);

  afterAll(async () => {
    await prisma.incident.deleteMany({
      where: { reportedById: { in: Object.values(users) } },
    });
    await prisma.serviceRequest.deleteMany({
      where: {
        booking: { patientProfile: { patientCode: { startsWith: RUN } } },
      },
    });
    await removePatients(prisma, RUN);
    await prisma.doctorLeave.deleteMany({
      where: { requestedById: { in: Object.values(users) } },
    });
    await prisma.user.updateMany({
      where: { email: { startsWith: RUN } },
      data: { isActive: false },
    });
    await app.close();
  });

  it('knows a patient who is already registered, and joins two profiles', async () => {
    const nationalId = String(Date.now()).slice(-12).padStart(12, '0');
    const phone = `09${String(Date.now()).slice(-8)}`;
    const one = await newPatient({ nationalId, phone });
    expect(one.id).toBeDefined();
    const again = (more: object) =>
      call('RECEPTIONIST', 'post', '/patients', {
        fullName: `Khác Hẳn ${RUN}`,
        dateOfBirth: '1970-02-02',
        gender: 'MALE',
        ...more,
      });
    expect(await again({ nationalId })).toBe('PATIENT.SAME_NATIONAL_ID');
    expect(await again({ phone })).toBe('PATIENT.SAME_PHONE');
    expect(
      await again({
        fullName: `NGUYEN THI THU ${RUN} ${patientCount}`,
        dateOfBirth: `1990-01-${String(patientCount).padStart(2, '0')}`,
      }),
    ).toBe('PATIENT.SAME_PERSON');

    const two = await newPatient({ phone, sharesPhone: true });
    const visit = await arrive(two.id, { urgent: true });
    await call('RECEPTIONIST', 'post', `/visits/${visit.id}/leave`, {
      reason: 'Bận việc',
    });
    const merge = {
      keptId: one.id,
      goneId: two.id,
      take: [],
      reason: 'Cùng một người',
      papersChecked: true,
    };
    expect(await call('RECEPTIONIST', 'post', '/patients/merge', merge)).toBe(
      'AUTH.PERMISSION_DENIED',
    );
    const { mergeId } = await call<{ mergeId: string }>(
      'CLINICAL_LEAD',
      'post',
      '/patients/merge',
      merge,
    );
    const visitOf = () =>
      prisma.visit.findUniqueOrThrow({ where: { id: visit.id } });
    expect((await visitOf()).patientProfileId).toBe(one.id);
    const { patientCode } = await prisma.patientProfile.findUniqueOrThrow({
      where: { id: two.id },
    });
    // The old code still finds the person
    const found = await call<{ id: string }[]>(
      'RECEPTIONIST',
      'get',
      `/patients?search=${patientCode}`,
    );
    expect(found.map((p) => p.id)).toEqual([one.id]);

    await call('CLINICAL_LEAD', 'post', `/patients/merges/${mergeId}/undo`);
    expect((await visitOf()).patientProfileId).toBe(two.id);
  });

  it('takes cash only into an open drawer, and closes it with the count', async () => {
    const { id } = await newPatient();
    const visit = await arrive(id);
    expect(await pay(visit, { method: 'CASH' })).toBe('CASHIER.NO_SHIFT');
    const { expectedOpening } = await call<{ expectedOpening: number }>(
      'CASHIER',
      'get',
      '/cash-shifts/current',
    );
    await call('CASHIER', 'post', '/cash-shifts', {
      openingCash: expectedOpening,
    });
    expect(
      await call('CASHIER', 'post', '/cash-shifts', {
        openingCash: expectedOpening,
      }),
    ).toBe('CASHIER.SHIFT_OPEN');

    const idempotencyKey = randomUUID();
    const { charges } = await call<Visit>(
      'CASHIER',
      'get',
      `/visits/${visit.id}`,
    );
    const press = {
      method: 'CASH',
      cashGiven: 500_000,
      idempotencyKey,
      chargeIds: charges.map((c) => c.id),
      amount: 200_000,
    };
    const paid = await pay(visit, press);
    expect(paid).toMatchObject({ receipts: [{}] });
    // The same press sent twice is one payment
    const repeated = await pay(visit, press);
    expect((repeated as Visit).receipts).toHaveLength(1);

    const [receipt] = (paid as Visit).receipts;
    const print = () =>
      call<string>('CASHIER', 'get', `/visits/receipts/${receipt.id}/print`);
    expect(await print()).not.toContain('BẢN IN LẠI');
    expect(await print()).toContain('BẢN IN LẠI');

    const invoice = await call<{ id: string; amount: number }>(
      'CASHIER',
      'post',
      '/tax-invoices/single',
      { receiptIds: [receipt.id], buyerName: 'Công ty Thử' },
    );
    expect(invoice.amount).toBe(200_000);
    expect(
      await call('CASHIER', 'post', '/tax-invoices/single', {
        receiptIds: [receipt.id],
      }),
    ).toBe('INVOICE.NOTHING_LEFT');
    const replaced = await call<{ amount: number; kind: string }>(
      'CASHIER',
      'post',
      `/tax-invoices/${invoice.id}/replace`,
      { reason: 'Sai tên công ty', buyerName: 'Công ty Đúng' },
    );
    expect(replaced).toMatchObject({ amount: 200_000, kind: 'REPLACEMENT' });

    const close = (more: object) =>
      call<{ id: string; status: string }>(
        'CASHIER',
        'post',
        '/cash-shifts/current/close',
        {
          denominations: { '100000': 2 },
          countedTransfer: 0,
          countedCard: 0,
          leftInDrawer: 0,
          receiverId: users.OWNER,
          ...more,
        },
      );
    expect(await close({ denominations: { '100000': 1 } })).toBe(
      'CASHIER.DIFFERENCE_REASON',
    );
    const closed = await close({
      differenceReason: 'Tiền đầu ca để riêng',
    });
    expect(closed.status).toBe('CLOSED');
    expect(
      await call('CASHIER', 'post', `/cash-shifts/${closed.id}/receive`),
    ).toBe('CASHIER.NOT_RECEIVER');
    expect(
      await call('OWNER', 'post', `/cash-shifts/${closed.id}/receive`),
    ).toMatchObject({ status: 'HANDED_OVER' });
  });

  it('asks the owner for a discount above the limit, and waits', async () => {
    const { id } = await newPatient();
    const visit = await arrive(id);
    const base = `/visits/${visit.id}`;
    expect(
      await call('CASHIER', 'put', `${base}/discount`, {
        percent: 50,
        reason: 'REGULAR_PATIENT',
      }),
    ).toBe('BILLING.DISCOUNT_TOO_HIGH');
    await call('CASHIER', 'post', `${base}/discount-requests`, {
      percent: 50,
      reason: 'REGULAR_PATIENT',
    });
    expect(await pay(visit)).toBe('BILLING.DISCOUNT_PENDING');
    const waiting = await call<{ id: string; visitId: string }[]>(
      'OWNER',
      'get',
      '/visits/discount-requests/waiting',
    );
    const asked = waiting.find((r) => r.visitId === visit.id)!;
    await call(
      'OWNER',
      'post',
      `/visits/discount-requests/${asked.id}/approve`,
    );
    const cheaper = await call<Visit>('CASHIER', 'get', base);
    expect(unpaid(cheaper)[0].amount).toBe(100_000);
    expect(await pay(cheaper)).toMatchObject({ receipts: [{}] });
  });

  it('moves an appointment, and lists the calls when the doctor is away', async () => {
    const { id: patientProfileId } = await newPatient();
    const date = dayFromNow(3);
    const slot = { doctorId: users.DOCTOR, date, startTime: '09:00' };
    const booking = await call<{ id: string; status: string }>(
      'RECEPTIONIST',
      'post',
      '/appointments',
      { patientProfileId, ...slot },
    );
    expect(booking.status).toBe('CONFIRMED');
    const move = (more: object) =>
      call<{ startTime: string }>(
        'RECEPTIONIST',
        'put',
        `/appointments/${booking.id}/time`,
        { ...slot, ...more },
      );
    expect(await move({ startTime: '20:00' })).toBe('BOOKING.SLOT_TAKEN');
    expect(await move({ startTime: '10:00' })).toMatchObject({
      startTime: '10:00',
    });

    await call('DOCTOR', 'post', '/leaves', {
      doctorId: users.DOCTOR,
      from: date,
      to: date,
      part: 'MORNING',
      reason: 'Việc gia đình',
    });
    const leaves = await call<
      { id: string; doctorId: string; affected: number; reason: string }[]
    >('OWNER', 'get', '/leaves');
    const leave = leaves.find((l) => l.doctorId === users.DOCTOR)!;
    expect(leave).toMatchObject({ affected: 1, reason: 'Việc gia đình' });
    // Colleagues at the desk learn of it only once it is approved
    const atDesk = await call<{ id: string }[]>(
      'RECEPTIONIST',
      'get',
      '/leaves',
    );
    expect(atDesk.some((l) => l.id === leave.id)).toBe(false);

    await call('OWNER', 'post', `/leaves/${leave.id}/approve`);
    const calls = await call<
      { id: string; kind: string; booking: { id: string } | null }[]
    >('RECEPTIONIST', 'get', '/calls');
    const task = calls.find((c) => c.booking?.id === booking.id)!;
    expect(task.kind).toBe('DOCTOR_AWAY');
    expect(await move({ startTime: '11:00' })).toBe('BOOKING.SLOT_TAKEN');
    expect(
      await call('RECEPTIONIST', 'post', `/calls/${task.id}/attempts`, {
        result: 'WILL_COME',
      }),
    ).toBe('CALL.WRONG_RESULT');
    await call('RECEPTIONIST', 'post', `/calls/${task.id}/attempts`, {
      result: 'NO_ANSWER',
    });
    await call('RECEPTIONIST', 'post', `/calls/${task.id}/attempts`, {
      result: 'CANCELLED',
    });
    expect(
      await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } }),
    ).toMatchObject({ status: 'CANCELLED' });
  });

  it('lets a doctor decide what was asked for online before anybody pays', async () => {
    const cbc = await serviceId('Tổng phân tích tế bào máu');
    const kidneys = await serviceId('Chức năng thận');
    const ask = (serviceIds: string[]) =>
      call<{ id: string; items: { id: string; serviceId: string }[] }>(
        'PATIENT',
        'post',
        '/service-requests',
        {
          doctorId: users.DOCTOR,
          date: dayFromNow(2),
          startTime: '14:00',
          serviceIds,
          hasSymptoms: true,
        },
      );
    expect(await ask([await serviceId('X-quang')])).toBe('REQUEST.NO_XRAY');
    const asked = await ask([cbc, kidneys]);
    const path = `/service-requests/${asked.id}`;
    expect(await call('RECEPTIONIST', 'post', `${path}/confirm`)).toBe(
      'REQUEST.CALL_FIRST',
    );
    await call('RECEPTIONIST', 'post', `${path}/confirm`, {
      callNote: 'Mệt nhẹ, không sốt',
    });
    const item = (service: string) =>
      asked.items.find((i) => i.serviceId === service)!.id;
    const review = (reason?: string) =>
      call<{ status: string }>('DOCTOR', 'post', `${path}/review`, {
        items: [
          { itemId: item(cbc), decision: 'APPROVED' },
          { itemId: item(kidneys), decision: 'DECLINED', reason },
        ],
      });
    expect(await review()).toBe('REQUEST.REASON_NEEDED');
    expect(await review('Chưa cần làm')).toMatchObject({ status: 'REVIEWED' });
    expect(await call('DOCTOR', 'post', `${path}/order`)).toBe(
      'VISIT.NOT_ARRIVED',
    );
    expect(await call('NURSE', 'get', '/service-requests')).toBe(
      'AUTH.PERMISSION_DENIED',
    );
  });

  it('calls the doctor about a dangerous result before it is approved', async () => {
    const visit = await inTheRoom();
    const ordered = await call<Visit>(
      'DOCTOR',
      'post',
      `/visits/${visit.id}/orders`,
      { items: [{ serviceId: await serviceId('Đường huyết đói') }] },
    );
    const path = `/orders/${ordered.orders[0].id}`;
    await pay(visit);
    const enter = (value: number) =>
      call('TECHNICIAN', 'put', `${path}/result`, {
        values: [{ code: 'GLU', value }],
      });
    await call('TECHNICIAN', 'post', `${path}/sample`);
    await enter(1.9);
    expect(await call('TECHNICIAN', 'post', `${path}/approve`)).toBe(
      'RESULT.CALL_DOCTOR_FIRST',
    );
    const alerts = () =>
      call<{ critical: { orderId: string }[] }>(
        'DOCTOR',
        'get',
        '/safety/alerts',
      );
    expect((await alerts()).critical.map((a) => a.orderId)).toContain(
      ordered.orders[0].id,
    );

    // Nobody reacted for ten minutes: the lead hears of it, once
    const later = new Date(Date.now() + 11 * 60_000);
    const work = app.get(OrderWorkService, { strict: false });
    await work.escalate(later);
    await work.escalate(later);
    const told = await prisma.notification.count({
      where: { userId: users.CLINICAL_LEAD, code: 'RESULT_ESCALATED' },
    });
    expect(told).toBe(1);

    await call('TECHNICIAN', 'post', `${path}/called`, {
      to: 'BS trực',
      how: 'Điện thoại',
      readBack: true,
    });
    await call('TECHNICIAN', 'post', `${path}/approve`);
    await call('DOCTOR', 'post', `${path}/acknowledge`, {
      action: 'Cho uống nước đường',
    });
    expect((await alerts()).critical).toEqual([]);
    const { orders } = await call<Visit>(
      'DOCTOR',
      'get',
      `/visits/${visit.id}`,
    );
    expect(orders[0]).toMatchObject({
      progress: 'APPROVED',
      values: [{ code: 'GLU', flag: 'CRITICAL_LOW' }],
    });
    await call('RECEPTIONIST', 'post', `/visits/${visit.id}/leave`, {
      reason: 'Chuyển viện',
    });
  });

  it('gives an injection only after identity and consent, and hears of a reaction', async () => {
    const visit = await inTheRoom();
    const { orders } = await call<Visit>(
      'DOCTOR',
      'post',
      `/visits/${visit.id}/orders`,
      { items: [{ serviceId: await serviceId('Tiêm bắp') }] },
    );
    const path = `/orders/${orders[0].id}`;
    await call(
      'NURSE',
      'put',
      `/patients/${visit.patientProfileId}/allergies`,
      {
        status: 'NONE',
      },
    );
    const inject = (more: object) =>
      call('NURSE', 'post', `${path}/procedure`, {
        identityChecked: true,
        consentBy: 'Người bệnh',
        note: 'Tiêm cơ delta trái',
        medicines: [
          {
            name: 'Diclofenac',
            dose: '75 mg',
            lot: 'L1',
            expiry: dayFromNow(90),
          },
        ],
        ...more,
      });
    expect(await inject({ identityChecked: false })).toBe(
      'PROCEDURE.IDENTITY_FIRST',
    );
    expect(await inject({ consentBy: undefined })).toBe(
      'PROCEDURE.CONSENT_NEEDED',
    );
    await inject({});
    expect(await call('NURSE', 'post', `${path}/observation-end`, {})).toBe(
      'PROCEDURE.EARLY_REASON',
    );
    await call('NURSE', 'post', `${path}/observation-end`, {
      reaction: 'Nổi mẩn ở tay',
      earlyReason: 'Có phản ứng',
    });
    const incident = await call<{ number: string }>(
      'NURSE',
      'post',
      '/safety/incidents',
      {
        kind: 'DRUG_REACTION',
        level: 'G',
        place: 'Phòng tiêm',
        happenedAt: new Date().toISOString(),
        medicine: 'Diclofenac, L1',
        what: 'Nổi mẩn 5 phút sau khi tiêm',
        action: 'Báo bác sĩ, theo dõi',
        orderId: orders[0].id,
      },
    );
    expect(incident.number).toMatch(/^SC\d\d-/);
    const { severeIncidents } = await call<{
      severeIncidents: { number: string }[];
    }>('CLINICAL_LEAD', 'get', '/safety/alerts');
    expect(severeIncidents.map((i) => i.number)).toContain(incident.number);
    await call('RECEPTIONIST', 'post', `/visits/${visit.id}/leave`, {
      reason: 'Về nhà',
    });
  });

  it('signs a record, prints it, and hands out the batch that expires first', async () => {
    const medicine = await prisma.medicine.create({
      data: {
        code: RUN,
        genericName: `Thuốc ${RUN}`,
        defaultPrice: 2_000,
      },
    });
    const receive = (lot: string, days: number, quantity: number) =>
      call('PHARMACIST', 'post', '/stock/batches', {
        medicineId: medicine.id,
        lot,
        expiry: dayFromNow(days),
        quantity,
        supplierBill: 'HD-1',
      });
    expect(await receive('OLD', -1, 5)).toBe('STOCK.EXPIRED');
    await receive('LATE', 300, 50);
    await receive('SOON', 30, 6);

    const visit = await inTheRoom();
    const path = `/visits/${visit.id}`;
    await call(
      'NURSE',
      'put',
      `/patients/${visit.patientProfileId}/allergies`,
      {
        status: 'NONE',
      },
    );
    const save = (version: number) =>
      call<Visit>('DOCTOR', 'put', `${path}/record`, {
        version,
        chiefComplaint: 'Ho 3 ngày',
        illnessHistory: 'Ho khan <b>nhẹ</b>',
        clinicalFindings: 'Phổi trong',
        diagnosisCode: 'A97.9',
        diagnosisName: 'Sốt xuất huyết Dengue',
        treatmentPlan: 'Nghỉ ngơi',
        outcome: 'STABLE_HOME',
      });
    const saved = await save(visit.medicalRecord.version);
    // Somebody else had the page open since before
    expect(await save(visit.medicalRecord.version)).toBe(
      'EMR.VERSION_CONFLICT',
    );
    expect(saved.medicalRecord.version).toBeGreaterThan(
      visit.medicalRecord.version,
    );
    await call('DOCTOR', 'put', `${path}/prescription`, {
      items: [
        {
          medicineId: medicine.id,
          medicineName: medicine.genericName,
          dosage: '1 viên',
          frequency: 'x',
          frequencyCode: 'TWICE_DAILY',
          routeCode: 'ORAL',
          durationDays: 5,
          quantity: 10,
        },
      ],
    });
    await call('DOCTOR', 'post', `${path}/sign`, {});

    const document = (kind: string) =>
      call<string>('DOCTOR', 'get', `${path}/document?kind=${kind}`);
    const record = await document('RECORD');
    expect(record).toContain('Ho khan &lt;b&gt;nhẹ&lt;/b&gt;');
    expect(record).toContain('Sốt xuất huyết Dengue (A97.9)');
    expect(await document('PRESCRIPTION')).toContain('ngày 2 lần');
    expect(await document('TRANSFER')).toBe('EMR.NOT_FOUND');
    expect(await call('DOCTOR', 'get', `${path}/export`)).toMatchObject({
      form: '15/BV-01',
      seal: { algorithm: 'SHA-256' },
    });
    const log = await call<{ action: string }[]>(
      'DOCTOR',
      'get',
      `${path}/access-log`,
    );
    expect(log.map((l) => l.action)).toEqual(
      expect.arrayContaining(['RECORD_PRINT', 'RECORD_EXPORT']),
    );

    // Dengue has to be reported
    const diseases = await call<{ id: string; visitId: string }[]>(
      'DOCTOR',
      'get',
      '/safety/diseases',
    );
    const report = diseases.find((d) => d.visitId === visit.id)!;
    const left = await call<{ visitId: string }[]>(
      'DOCTOR',
      'post',
      `/safety/diseases/${report.id}/reported`,
      { how: 'Gọi trạm y tế phường' },
    );
    expect(left.some((d) => d.visitId === visit.id)).toBe(false);

    await pay(visit);
    const handOut = (identityChecked: boolean) =>
      call('PHARMACIST', 'patch', `${path}/medicine`, {
        status: 'DISPENSED',
        identityChecked,
      });
    expect(await handOut(false)).toBe('PRESCRIPTION.IDENTITY_FIRST');
    await handOut(true);
    const batches = await prisma.medicineBatch.findMany({
      where: { medicineId: medicine.id },
      orderBy: { expiry: 'asc' },
    });
    expect(batches.map((b) => [b.lot, b.quantity])).toEqual([
      ['SOON', 0],
      ['LATE', 46],
    ]);

    const recall = await call<{ recipients: { visitId: string }[] }>(
      'PHARMACIST',
      'post',
      `/stock/batches/${batches[0].id}/hold`,
      { reason: 'Công văn thu hồi', document: 'CV-01' },
    );
    expect(recall.recipients.map((r) => r.visitId)).toEqual([visit.id]);
    expect(
      await call(
        'PHARMACIST',
        'post',
        `/stock/batches/${batches[1].id}/count`,
        {
          counted: 45,
        },
      ),
    ).toBe('STOCK.COUNT_REASON');
    await expect(
      prisma.medicineBatch.update({
        where: { id: batches[1].id },
        data: { quantity: -1 },
      }),
    ).rejects.toThrow();
  });

  it('shows the day board to the desk without what the desk may not know', async () => {
    const board = await call<object[]>('RECEPTIONIST', 'get', '/boards/day');
    expect(Array.isArray(board) && board.length).toBeGreaterThan(0);
    const text = JSON.stringify(board);
    expect(text).not.toMatch(/allerg|systolic|dueAmount/);
  });
});
