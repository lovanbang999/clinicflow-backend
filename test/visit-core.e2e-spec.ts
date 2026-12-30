import { Test } from '@nestjs/testing';
import { removePatients } from './remove-patients';
import { PaymentMethod, Prisma, StaffRole } from '@prisma/client';
import { ApiException } from '../src/common/exceptions/api.exception';
import { getClinicTodayUtc } from '../src/common/utils/date.util';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { SequenceService } from '../src/core/database/sequence.service';
import type { VisitEvent } from '../src/core/visits/visit-flow';
import { VisitRecords } from '../src/core/visits/visit-records';
import { sealOf } from '../src/core/visits/record-seal';
import {
  ArrivalInput,
  MoveDetails,
  VisitStore,
} from '../src/core/visits/visit-store';

/**
 * Whole visits against a real database: what is stored, what the old screens
 * read, and what the database itself refuses. The rules have their own tests in
 * visit-flow.spec.ts.
 */
const RUN = `visit${Date.now()}`;
const TODAY = getClinicTodayUtc();
const FEE = 150_000;
const CASH = { method: PaymentMethod.CASH };

describe('Visit core (e2e)', () => {
  let prisma: PrismaService;
  let store: VisitStore;
  let records: VisitRecords;
  let doctorId: string;
  let otherDoctorId: string;
  let service: { id: string; name: string };
  let medicines: { id: string; name: string }[];
  let patientId: string;
  let count = 0;

  const codeOf = (error: unknown) =>
    error instanceof ApiException
      ? (error.getResponse() as { messageCode: string }).messageCode
      : String((error as Error).message);
  const refusal = (work: Promise<unknown>) =>
    work.then(() => 'nothing refused', codeOf);

  const move = (visitId: string, event: VisitEvent, details?: MoveDetails) =>
    store.transaction((tx) =>
      store.move(tx, visitId, event, doctorId, details),
    );
  const take = (visitId: string, by = doctorId) =>
    store.transaction((tx) => store.take(tx, visitId, by));
  const read = (visitId: string) =>
    prisma.visit.findUniqueOrThrow({
      where: { id: visitId },
      include: {
        charges: { orderBy: { createdAt: 'asc' } },
        orders: true,
        receipts: true,
        booking: true,
        medicalRecord: { include: { prescription: true, snapshot: true } },
        invoices: { include: { items: true, payments: true } },
      },
    });
  const pay = async (visitId: string) => {
    const { charges } = await read(visitId);
    const chargeIds = charges
      .filter((c) => c.status === 'UNPAID' || c.status === 'OWED')
      .map((c) => c.id);
    return move(visitId, { type: 'PAY', chargeIds }, { payment: CASH });
  };
  const order = (visitId: string) =>
    store.transaction((tx) =>
      store.order(tx, visitId, doctorId, [
        {
          serviceId: service.id,
          name: service.name,
          performerType: 'TECHNICIAN',
          isProcedure: false,
          price: 80_000,
        },
      ]),
    );

  const newPatient = async (
    data: Partial<Prisma.PatientProfileUncheckedCreateInput> = {},
  ) => {
    const { id } = await prisma.patientProfile.create({
      data: {
        fullName: 'Bệnh nhân thử',
        patientCode: `${RUN}-${++count}`,
        dateOfBirth: new Date('1990-05-01'),
        ...data,
      },
    });
    return id;
  };
  const arrive = async (input: Partial<ArrivalInput> = {}) => {
    patientId = input.patientProfileId ?? (await newPatient());
    const { visitId } = await store.transaction((tx) =>
      store.arrive(
        tx,
        {
          bookingId: null,
          patientProfileId: patientId,
          doctorId,
          visitDate: TODAY,
          urgent: false,
          ...input,
        },
        doctorId,
      ),
    );
    return visitId;
  };
  const measure = (visitId: string) =>
    records.saveVitals(visitId, { heartRate: 80 }, doctorId);
  /** Paid and measured: next is the doctor. */
  const ready = async () => {
    const id = await arrive();
    await pay(id);
    await measure(id);
    return id;
  };
  const writeRecord = (visitId: string) =>
    records.saveRecord(visitId, doctorId, {
      chiefComplaint: 'Ho 3 ngày',
      illnessHistory: 'Ho khan, sốt nhẹ',
      clinicalFindings: 'Phổi trong',
      diagnosisCode: 'J06',
      diagnosisName: 'Nhiễm khuẩn hô hấp trên cấp',
      outcome: 'STABLE_HOME',
    });
  const medicine = (i: number, more = {}) => ({
    medicineId: medicines[i].id,
    medicineName: medicines[i].name,
    dosage: '1 viên',
    frequency: '2 lần mỗi ngày',
    routeCode: 'ORAL',
    durationDays: 5,
    quantity: 10,
    ...more,
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [PrismaService, SequenceService, VisitStore, VisitRecords],
    }).compile();
    prisma = module.get(PrismaService);
    store = module.get(VisitStore);
    records = module.get(VisitRecords);

    const newDoctor = (name: string) =>
      prisma.user.create({
        data: {
          email: `${RUN}${name}@test.local`,
          username: `${RUN}${name}`,
          password: 'x',
          accountType: 'STAFF',
          fullName: `BS. ${name}`,
          staffRoles: { create: { role: StaffRole.DOCTOR } },
          doctorProfile: {
            create: {
              consultationFee: FEE,
              specialties: ['Nội'],
              qualifications: [],
            },
          },
        },
      });
    doctorId = (await newDoctor('one')).id;
    otherDoctorId = (await newDoctor('two')).id;
    await prisma.cashShift.create({
      data: {
        number: RUN,
        cashierId: doctorId,
        openingCash: 0,
        expectedOpening: 0,
      },
    });
    service = await prisma.service.create({
      data: {
        name: `Xét nghiệm ${RUN}`,
        serviceCode: RUN,
        durationMinutes: 10,
        price: 80_000,
        tags: [],
      },
    });
    medicines = await Promise.all(
      ['Amoxicillin', 'Vitamin C'].map(async (genericName, i) => {
        const { id } = await prisma.medicine.create({
          data: {
            code: `${RUN}-${i}`,
            genericName,
            defaultPrice: 1500,
            stockQuantity: 100,
          },
        });
        return { id, name: genericName };
      }),
    );
  });

  // Nobody may stay in the room: the next test needs an empty one
  afterEach(() =>
    prisma.visit.updateMany({
      where: { currentDoctorId: { in: [doctorId, otherDoctorId] } },
      data: { station: 'GONE_HOME', status: 'CLOSED' },
    }),
  );

  afterAll(async () => {
    await removePatients(prisma, RUN);
    await prisma.medicine.deleteMany({ where: { code: { startsWith: RUN } } });
    await prisma.service.delete({ where: { id: service.id } });
    await prisma.cashShift.deleteMany({ where: { number: RUN } });
    await prisma.user.deleteMany({ where: { username: { startsWith: RUN } } });
    await prisma.$disconnect();
  });
  it('goes from the front desk to the pharmacy without a booking', async () => {
    const id = await arrive();
    expect(await refusal(measure(id))).toBe('VISIT.FEE_UNPAID');

    const { receipt } = await pay(id);
    expect(receipt).toMatchObject({ kind: 'PAYMENT', amount: FEE });
    expect(receipt!.number).toMatch(/^PT\d{6}-\d{4}$/);
    expect(await refusal(take(id))).toBe('VISIT.VITALS_FIRST');
    await measure(id);
    await take(id);
    const { orderIds } = await order(id);
    await pay(id);
    expect(await read(id)).toMatchObject({ station: 'DIAGNOSTICS' });
    await move(id, { type: 'START_ORDER', orderId: orderIds[0] });
    await move(id, { type: 'RESULT', orderId: orderIds[0] });
    expect(await read(id)).toMatchObject({ station: 'DIAGNOSTICS' });
    await move(id, { type: 'APPROVE', orderId: orderIds[0] });
    expect(await read(id)).toMatchObject({ station: 'AWAITING_CONCLUSION' });

    await take(id);
    await writeRecord(id);
    await records.saveAllergies(patientId, { status: 'NONE' }, doctorId);
    await records.savePrescription(id, doctorId, { items: [medicine(0)] });
    expect(await read(id)).toMatchObject({ station: 'WITH_DOCTOR' });

    await records.sign(id, doctorId);
    const signed = await read(id);
    expect(signed).toMatchObject({
      status: 'CLINICALLY_FINISHED',
      station: 'CHECKOUT',
    });
    expect(signed.medicalRecord!.prescription!.code).toMatch(
      /^00001[0-9a-z]{7}-C$/,
    );
    const { snapshot, retainUntil } = signed.medicalRecord!;
    expect(sealOf(snapshot!.content)).toBe(snapshot!.hash);
    expect(retainUntil!.getUTCFullYear()).toBe(TODAY.getUTCFullYear() + 10);

    expect(await refusal(records.dispense(id, doctorId))).toBe(
      'VISIT.MEDICINE_UNPAID',
    );
    await pay(id);
    await records.dispense(id, doctorId);
    expect(await read(id)).toMatchObject({
      status: 'CLOSED',
      station: 'GONE_HOME',
    });
    const { stockQuantity } = await prisma.medicine.findUniqueOrThrow({
      where: { id: medicines[0].id },
    });
    expect(stockQuantity).toBe(90);
  });

  it('keeps the booking, invoices and queue of the old screens in step', async () => {
    const patientProfileId = await newPatient();
    const booking = await prisma.booking.create({
      data: {
        patientProfileId,
        doctorId,
        bookingCode: `${RUN}-B`,
        bookingDate: TODAY,
        status: 'CONFIRMED',
      },
    });
    const id = await arrive({ patientProfileId, bookingId: booking.id });
    const state = async () => {
      const { booking: b, medicalRecord, invoices } = await read(id);
      return [
        b!.status,
        medicalRecord!.visitStep,
        ...invoices.map((i) => `${i.invoiceType} ${i.status}`).sort(),
      ];
    };
    expect(await state()).toEqual([
      'CHECKED_IN',
      'SYMPTOMS_TAKEN',
      'CONSULTATION DRAFT',
    ]);
    expect(
      await prisma.bookingQueue.count({ where: { bookingId: booking.id } }),
    ).toBe(1);
    expect(
      await refusal(arrive({ patientProfileId, bookingId: booking.id })),
    ).toBe('BOOKING.ALREADY_IN_QUEUE');

    await pay(id);
    await measure(id);
    await take(id);
    expect((await state())[0]).toBe('IN_PROGRESS');
    await order(id);
    // Until something is paid they show the examination
    expect(await state()).toEqual([
      'IN_PROGRESS',
      'SERVICES_ORDERED',
      'CONSULTATION PAID',
      expect.stringMatching(/^(LAB|SERVICE) DRAFT$/),
    ]);
    await pay(id);
    const { invoices } = await read(id);
    expect(
      invoices.map((i) => Number(i.payments[0].amountPaid)).sort(),
    ).toEqual([FEE, 80_000].sort());
    await move(id, { type: 'LEAVE' }, { endReason: 'Bận việc' });
    expect((await state())[0]).toBe('COMPLETED'); // Seen by the doctor
    expect(
      await prisma.bookingQueue.count({ where: { bookingId: booking.id } }),
    ).toBe(0);
  });

  it('sends nobody home with an unfinished record, and never changes a signed one', async () => {
    const id = await arrive({ urgent: true });
    await take(id);
    expect(await refusal(records.sign(id, doctorId))).toBe(
      'EMR.RECORD_INCOMPLETE',
    );
    await writeRecord(id);
    await records.savePrescription(id, doctorId, { items: [medicine(1)] });
    expect((await records.missing(id)).required).toEqual(['allergies']);
    await records.saveAllergies(patientId, { status: 'NONE' }, doctorId);
    await records.sign(id, doctorId);

    const where = { visitId: id };
    const denied = /cannot be changed|is kept until|written once/;
    expect(await refusal(writeRecord(id))).toBe('VISIT.ENDED');
    expect(
      await refusal(
        prisma.medicalRecord.update({ where, data: { diagnosisName: 'Khác' } }),
      ),
    ).toMatch(denied);
    expect(await refusal(prisma.medicalRecord.delete({ where }))).toMatch(
      denied,
    );
    expect(
      await refusal(
        prisma.prescriptionItem.updateMany({
          where: { prescription: { record: where } },
          data: { quantity: 99 },
        }),
      ),
    ).toMatch(denied);
    await prisma.receipt.findMany({ where });

    await records.addAddendum(id, doctorId, {
      reason: 'Đính chính',
      content: 'Ho 4 ngày',
    });
    expect(
      await prisma.medicalRecordAddendum.count({
        where: { medicalRecord: where },
      }),
    ).toBe(1);
  });

  it('refuses medicine the patient is allergic to, unless the doctor says why', async () => {
    const id = await arrive({ urgent: true });
    await take(id);
    await records.saveAllergies(
      patientId,
      { status: 'KNOWN', items: [{ substance: 'Penicilin' }] },
      doctorId,
    );
    const prescribe = (item: ReturnType<typeof medicine>) =>
      refusal(records.savePrescription(id, doctorId, { items: [item] }));
    expect(await prescribe(medicine(0))).toBe('PRESCRIPTION.ALLERGY');
    expect(await prescribe(medicine(1))).toBe('nothing refused');
    expect(
      await prescribe(medicine(0, { allergyReason: 'Đã thử phản ứng' })),
    ).toBe('nothing refused');
    expect(await prescribe({ ...medicine(0), medicineId: '' })).toBe(
      'PRESCRIPTION.NOT_IN_CATALOGUE',
    );
    expect(await prescribe(medicine(1, { durationDays: 31 }))).toBe(
      'PRESCRIPTION.TOO_LONG',
    );
  });

  it('replaces a signed prescription by one with its own code', async () => {
    const id = await arrive({ urgent: true });
    await take(id);
    await writeRecord(id);
    await records.saveAllergies(patientId, { status: 'NONE' }, doctorId);
    await records.savePrescription(id, doctorId, { items: [medicine(0)] });
    await records.sign(id, doctorId);
    const old = (await read(id)).medicalRecord!.prescription!;

    await records.replacePrescription(id, doctorId, 'Hết thuốc', {
      items: [medicine(1)],
    });
    const current = (await read(id)).medicalRecord!.prescription!;
    expect(current).toMatchObject({
      replacesId: old.id,
      replaceReason: 'Hết thuốc',
    });
    expect(current.code).not.toBe(old.code);
    expect(
      await prisma.prescription.count({ where: { record: { visitId: id } } }),
    ).toBe(2);
    const { charges } = await read(id);
    expect(
      charges.filter((c) => c.kind === 'MEDICINE').map((c) => c.status),
    ).toEqual(expect.arrayContaining(['DROPPED']));
  });

  it('takes a payment once when two cashiers press at the same time', async () => {
    const id = await arrive();
    const { charges } = await read(id);
    const event: VisitEvent = { type: 'PAY', chargeIds: [charges[0].id] };
    const results = await Promise.all(
      [1, 2, 3].map(() => refusal(move(id, event, { payment: CASH }))),
    );
    expect(results.filter((r) => r === 'nothing refused')).toHaveLength(1);
    const { receipts } = await read(id);
    expect(receipts).toHaveLength(1);
    expect(
      await refusal(prisma.receipt.delete({ where: { id: receipts[0].id } })),
    ).toMatch(/written once/);
  });

  it('lets a doctor take one patient at a time', async () => {
    const [a, b] = [await ready(), await ready()];
    const results = await Promise.all([refusal(take(a)), refusal(take(b))]);
    expect(results.sort()).toEqual(['BOOKING.DOCTOR_BUSY', 'nothing refused']);
  });

  it('keeps the price of a charge when the price list changes', async () => {
    const id = await arrive({ urgent: true });
    await take(id);
    await order(id);
    await prisma.service.update({
      where: { id: service.id },
      data: { price: 999_000 },
    });
    const { charges } = await read(id);
    const charge = charges.find((c) => c.kind === 'SERVICE')!;
    expect(charge.amount).toBe(80_000);
    expect(
      await refusal(
        prisma.chargeItem.update({
          where: { id: charge.id },
          data: { listPrice: 1, amount: 1 },
        }),
      ),
    ).toMatch(/price of a charge is fixed/);
  });

  it('lets an invited doctor add findings to the same record', async () => {
    const id = await ready();
    await take(id);
    const fee = await store.consultationFee(prisma, otherDoctorId);
    await move(id, {
      type: 'REFER',
      byId: doctorId,
      atDesk: false,
      doctorId: otherDoctorId,
      back: true,
      fee,
    });
    await pay(id);
    await take(id, otherDoctorId);
    await store.transaction(async (tx) => {
      await records.savePartNotes(tx, id, otherDoctorId, 'Mắt bình thường');
      await store.move(
        tx,
        id,
        { type: 'FINISH_PART', doctorId: otherDoctorId },
        otherDoctorId,
      );
    });
    expect(await read(id)).toMatchObject({
      doctorId,
      currentDoctorId: doctorId,
    });
    expect(await prisma.medicalRecord.count({ where: { visitId: id } })).toBe(
      1,
    );
  });
});
