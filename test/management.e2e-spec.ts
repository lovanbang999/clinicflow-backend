import { Workbook } from 'exceljs';
import * as request from 'supertest';
import { getClinicDateString } from '../src/common/utils/date.util';
import { PricesService } from '../src/modules/price-list/prices.service';
import { DiseasesService } from '../src/modules/safety/diseases.service';
import { openClinic } from './clinic';
import type { Clinic, Visit } from './clinic';

/** The owner and the clinical lead, as the screens of Phase 7 see the clinic. */
const RUN = `mgmt${Date.now()}`;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const dayFromNow = (days: number) =>
  getClinicDateString(new Date(Date.now() + days * DAY_MS));
const today = dayFromNow(0);

interface Report {
  total: { net: number; medicine: number; refunded: number };
  days: { net: number }[];
  months: { net: number }[];
  doctors: { net: number; doctorId: string | null; without: string | null }[];
  services: { net: number }[];
  methods: { net: number }[];
}
interface Limits {
  waiting: number;
  limits: {
    id: string;
    code: string;
    low: number | null;
    criticalLow: number | null;
    criticalHigh: number | null;
  }[];
}

describe('Management (e2e)', () => {
  let clinic: Clinic;
  let call: Clinic['call'];
  let prisma: Clinic['prisma'];
  const madeServices: string[] = [];
  const madeUsers: string[] = [];

  beforeAll(async () => {
    clinic = await openClinic(RUN);
    ({ call, prisma } = clinic);
  }, 60_000);

  afterAll(async () => {
    await prisma.priceChange.deleteMany({
      where: { refId: { in: [...madeServices, clinic.users.DOCTOR] } },
    });
    await prisma.service.deleteMany({ where: { id: { in: madeServices } } });
    await prisma.medicine.deleteMany({
      where: { genericName: { contains: RUN } },
    });
    await prisma.user.updateMany({
      where: { id: { in: madeUsers } },
      data: { isActive: false },
    });
    await clinic.close();
  });

  /** The doctor sees one patient at a time: each test leaves the room empty. */
  afterEach(async () => {
    await prisma.visit.updateMany({
      where: { currentDoctorId: clinic.users.DOCTOR, station: 'WITH_DOCTOR' },
      data: { station: 'WAITING_DOCTOR' },
    });
    await prisma.visitDoctor.updateMany({
      where: { doctorId: clinic.users.DOCTOR, status: 'EXAMINING' },
      data: { status: 'WAITING' },
    });
  });

  const newService = async (more: object = {}) => {
    const service = await call<{ id: string; price: number }>(
      'OWNER',
      'post',
      '/price-list/services',
      { name: `Dịch vụ ${RUN} ${madeServices.length}`, price: 80_000, ...more },
    );
    if (typeof service === 'object') madeServices.push(service.id);
    return service;
  };

  it('reports exactly what the receipts say, after a refund too', async () => {
    const report = () =>
      call<Report>(
        'OWNER',
        'get',
        `/management/reports?from=${today}&to=${today}`,
      );
    const before = await report();
    const { id } = await clinic.newPatient();
    const visit = await clinic.arrive(id, { urgent: true });
    await clinic.pay(visit);
    const paid = await report();
    expect(paid.total.net - before.total.net).toBe(200_000);
    const mine = (r: Report) =>
      r.doctors.find((d) => d.doctorId === clinic.users.DOCTOR)?.net ?? 0;
    expect(mine(paid) - mine(before)).toBe(200_000);

    const receipts = await prisma.receipt.groupBy({
      by: ['kind'],
      where: { createdAt: { gte: new Date(`${today}T00:00:00+07:00`) } },
      _sum: { amount: true },
    });
    const sum = (kind: string) =>
      receipts.find((r) => r.kind === kind)?._sum.amount ?? 0;
    const net = sum('PAYMENT') - sum('REFUND');
    const total = (rows: { net: number }[]) =>
      rows.reduce((all, row) => all + row.net, 0);
    expect(paid.total.net).toBe(net);
    for (const table of [
      paid.days,
      paid.months,
      paid.doctors,
      paid.services,
      paid.methods,
    ]) {
      expect(total(table)).toBe(net);
    }

    // The file says the same, and the log says who took it
    const { body } = await request(clinic.app.getHttpServer())
      .get(`/management/reports/file?from=${today}&to=${today}`)
      .set('Authorization', `Bearer ${clinic.tokens.OWNER}`)
      .set('Accept-Language', 'en')
      .buffer()
      .parse((res, done) => {
        const parts: Buffer[] = [];
        res.on('data', (part: Buffer) => parts.push(part));
        res.on('end', () => done(null, Buffer.concat(parts)));
      })
      .expect(200);
    const workbook = new Workbook();
    await workbook.xlsx.load(body as never);
    expect(workbook.worksheets).toHaveLength(5);
    for (const sheet of workbook.worksheets) {
      const last = sheet.lastRow!;
      expect(last.getCell(last.cellCount).value).toBe(net);
    }
    expect(
      await prisma.auditLog.count({
        where: { actorId: clinic.users.OWNER, action: 'REPORT_EXPORT' },
      }),
    ).toBe(1);

    expect(
      await call(
        'OWNER',
        'get',
        `/management/reports?from=${today}&to=${dayFromNow(1)}`,
      ),
    ).toBe('REPORT.PERIOD');
  });

  it('shows the owner today without a patient or a diagnosis', async () => {
    const visit = await clinic.inTheRoom();
    const patient = await prisma.patientProfile.findUniqueOrThrow({
      where: { id: visit.patientProfileId },
    });
    const overview = await call<{ here: number; stations: object[] }>(
      'OWNER',
      'get',
      '/management/overview',
    );
    expect(overview.here).toBeGreaterThan(0);
    const text = JSON.stringify(overview);
    expect(text).not.toContain(patient.fullName);
    expect(text).not.toMatch(/diagnosis|chiefComplaint|patientCode/i);
    expect(await call('CLINICAL_LEAD', 'get', '/management/overview')).toBe(
      'AUTH.PERMISSION_DENIED',
    );
  });

  it('counts a patient who walked in for the doctor, the same as the owner does', async () => {
    interface Summary {
      total: number;
      completed: number;
      revenue: number;
      sourceBreakdown: { walkIn: number };
      avgMinutes: number | null;
    }
    interface Mine {
      patients: {
        id: string;
        totalVisits: number;
        lastDiagnosis: string | null;
      }[];
      pagination: { total: number };
    }
    const figures = <T>(name: string) =>
      call<T>('DOCTOR', 'get', `/analytics/doctor/me/${name}`);
    const patients = (search = '') =>
      call<Mine>('DOCTOR', 'get', `/bookings/doctor/my-patients${search}`);

    const before = await figures<Summary>('summary');
    const { id } = await clinic.newPatient();
    const visit = await clinic.arrive(id, { urgent: true });
    // Waiting is not seen
    expect(
      (await patients()).patients.some((patient) => patient.id === id),
    ).toBe(false);
    await clinic.pay(visit);
    const path = `/visits/${visit.id}`;
    const taken = await call<Visit>('DOCTOR', 'post', `${path}/take`);
    await call('DOCTOR', 'put', `${path}/record`, {
      version: taken.medicalRecord.version,
      chiefComplaint: 'Ho',
      illnessHistory: 'Ho khan',
      clinicalFindings: 'Phổi trong',
      diagnosisCode: 'J00',
      diagnosisName: 'Cảm lạnh',
      outcome: 'STABLE_HOME',
    });
    await call('DOCTOR', 'post', `${path}/sign`, {});

    const after = await figures<Summary>('summary');
    expect(after.total - before.total).toBe(1);
    expect(after.completed - before.completed).toBe(1);
    expect(after.revenue - before.revenue).toBe(200_000);
    expect(after.sourceBreakdown.walkIn - before.sourceBreakdown.walkIn).toBe(
      1,
    );
    expect(after.avgMinutes).not.toBeNull();
    const report = await call<Report>(
      'OWNER',
      'get',
      `/management/reports?from=${today.slice(0, 8)}01&to=${today}`,
    );
    expect(after.revenue).toBe(
      report.doctors.find((d) => d.doctorId === clinic.users.DOCTOR)?.net,
    );

    const { patientCode } = await prisma.patientProfile.findUniqueOrThrow({
      where: { id },
    });
    const found = await patients(`?search=${patientCode}`);
    expect(found.pagination.total).toBe(1);
    expect(found.patients).toEqual([
      expect.objectContaining({
        id,
        totalVisits: 1,
        lastDiagnosis: 'Cảm lạnh',
      }),
    ]);
    // Newest first, one page at a time
    const page = await patients('?limit=1');
    expect(page.patients.map((patient) => patient.id)).toEqual([id]);
    expect(page.pagination.total).toBeGreaterThan(0);

    const recent = await figures<{ id: string }[]>('recent-patients');
    expect(recent[0].id).toBe(visit.id);
    const schedule =
      await figures<{ id: string; visit: { status: string } | null }[]>(
        'today-schedule',
      );
    // Signed and paid, nothing left to do
    expect(schedule.find((row) => row.id === visit.id)?.visit?.status).toBe(
      'CLOSED',
    );
    const week = await figures<{ count: number }[]>('weekly-bookings');
    expect(week.reduce((sum, d) => sum + d.count, 0)).toBeGreaterThan(0);
  });

  it('keeps a history of prices and starts a planned one on its day', async () => {
    const { id: refId } = await newService();
    const change = (price: number, effectiveFrom?: string) =>
      call<{
        price: number;
        changes: { id: string; price: number; appliedAt: string | null }[];
      }>('OWNER', 'post', '/price-list/prices', {
        kind: 'SERVICE',
        refId,
        price,
        effectiveFrom,
      });
    expect(await change(80_000)).toBe('PRICE.SAME');
    expect(await change(90_000, dayFromNow(-1))).toBe('PRICE.PAST');
    expect((await change(90_000)).price).toBe(90_000);
    const planned = await change(120_000, dayFromNow(3));
    expect(planned.price).toBe(90_000);
    // Another price for the same day takes its place
    const again = await change(110_000, dayFromNow(3));
    expect(again.changes.map((c) => c.price)).toEqual([110_000, 90_000]);

    const prices = clinic.app.get(PricesService, { strict: false });
    await prices.applyDue(new Date(Date.now() + 2 * DAY_MS));
    const priceNow = async () =>
      Number(
        (await prisma.service.findUniqueOrThrow({ where: { id: refId } }))
          .price,
      );
    expect(await priceNow()).toBe(90_000);
    // Two servers at once
    const later = new Date(Date.now() + 3 * DAY_MS);
    await Promise.all([prices.applyDue(later), prices.applyDue(later)]);
    expect(await priceNow()).toBe(110_000);
    expect(
      await call(
        'OWNER',
        'delete',
        `/price-list/prices/${again.changes[0].id}`,
      ),
    ).toBe('PRICE.STARTED');
  });

  it('stops a service without losing it, and keeps X-rays off the website', async () => {
    const online = { bookableOnline: true, radiation: true };
    expect(await newService(online)).toBe('CATALOGUE.NOT_ONLINE');
    const { id } = await newService({ bookableOnline: true });
    const patch = (body: object) =>
      call<{ isActive: boolean }>(
        'OWNER',
        'patch',
        `/price-list/services/${id}`,
        body,
      );
    expect(await patch({ radiation: true })).toBe('CATALOGUE.NOT_ONLINE');
    expect((await patch({ isActive: false })).isActive).toBe(false);
    const all = await call<{ id: string }[]>(
      'OWNER',
      'get',
      '/price-list/services',
    );
    expect(all.some((s) => s.id === id)).toBe(true);
    // A price here is not taken: it would leave no trace
    await patch({ isActive: true, price: 1 });
    expect(
      Number((await prisma.service.findUniqueOrThrow({ where: { id } })).price),
    ).toBe(80_000);
  });

  it('never prescribes a dietary supplement', async () => {
    const medicine = {
      genericName: `Vitamin ${RUN}`,
      defaultUnit: 'Viên',
      price: 3_000,
      registrationNumber: '123/2024/ĐKSP',
    };
    const add = (more: object = {}) =>
      call<{ id: string }>('OWNER', 'post', '/price-list/medicines', {
        ...medicine,
        ...more,
      });
    expect(await add()).toBe('MEDICINE.IS_SUPPLEMENT');
    const { id } = await add({ kind: 'SUPPLEMENT' });
    const found = await call<{ id: string }[]>(
      'DOCTOR',
      'get',
      `/medical-records/medicines?q=${RUN}`,
    );
    expect(found).toEqual([]);

    const visit = await clinic.inTheRoom();
    await call(
      'NURSE',
      'put',
      `/patients/${visit.patientProfileId}/allergies`,
      { status: 'NONE' },
    );
    const prescribe = () =>
      call('DOCTOR', 'put', `/visits/${visit.id}/prescription`, {
        items: [
          {
            medicineId: id,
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
    expect(await prescribe()).toBe('PRESCRIPTION.SUPPLEMENT');
  });

  it('adds a doctor who can work at once, and has one clinical lead', async () => {
    const room = await prisma.room.findFirstOrThrow();
    const { id: serviceId } = await newService();
    const person = (name: string, more: object) => ({
      email: `${RUN}-${name}@test.local`,
      username: `${RUN}-${name}`,
      fullName: name,
      licenseNumber: '1/HNO',
      licenseIssuedAt: '2020-01-01',
      ...more,
    });
    const doctor = await call<{ id: string; temporaryPassword: string }>(
      'OWNER',
      'post',
      '/admin/users',
      person('new', {
        roles: ['DOCTOR'],
        doctor: {
          specialties: ['Nội khoa'],
          roomId: room.id,
          serviceIds: [serviceId],
          fee: 250_000,
        },
      }),
    );
    madeUsers.push(doctor.id);
    expect(doctor.temporaryPassword).toBeTruthy();
    interface Member {
      id: string;
      state: string;
      doctor: object | null;
    }
    const team = await call<Member[]>('OWNER', 'get', '/admin/team');
    expect(team.find((m) => m.id === doctor.id)).toMatchObject({
      state: 'NEW',
      doctor: {
        room: { id: room.id },
        fee: 250_000,
        serviceIds: [serviceId],
        hasHours: false,
      },
    });
    expect(
      await call(
        'OWNER',
        'post',
        '/admin/users',
        person('lead', { roles: ['CLINICAL_LEAD'] }),
      ),
    ).toBe('USER.ONE_LEAD');
    expect(
      await call(
        'OWNER',
        'patch',
        `/admin/users/${clinic.users.OWNER}/suspend`,
        {
          isActive: false,
        },
      ),
    ).toBe('USER.OWN_ACCOUNT');
  });

  it('uses alarm limits only after the clinical lead signed them', async () => {
    const { limits } = await call<Limits>(
      'CLINICAL_LEAD',
      'get',
      '/review/limits',
    );
    const signed = (
      change: (l: Limits['limits'][number]) => object = () => ({}),
    ) =>
      call<Limits>('CLINICAL_LEAD', 'put', '/review/limits', {
        limits: limits.map((l) => ({
          id: l.id,
          low: l.criticalLow ?? undefined,
          high: l.criticalHigh ?? undefined,
          ...change(l),
        })),
      });
    const withRange = limits.find((l) => l.low !== null)!;
    expect(
      await signed((l) =>
        l.id === withRange.id ? { low: Number(withRange.low) + 0.1 } : {},
      ),
    ).toBe('LIMITS.INSIDE');
    expect((await signed()).waiting).toBe(0);
    expect(
      await call('CLINICAL_LEAD', 'put', '/review/limits', {
        limits: [{ id: withRange.id }],
      }),
    ).toBe('LIMITS.CHANGED');

    // Another unit makes the signature worthless, until it is signed again
    const { id } = await newService({
      parameters: [{ name: 'Kali', unit: 'mmol/L', low: 3.5, high: 5.1 }],
    });
    const waiting = await call<Limits>(
      'CLINICAL_LEAD',
      'get',
      '/review/limits',
    );
    expect(waiting.waiting).toBe(1);
    await prisma.service.update({ where: { id }, data: { isActive: false } });
  });

  it('shows a signed record with gaps until somebody has looked', async () => {
    const visit = await clinic.inTheRoom();
    const path = `/visits/${visit.id}`;
    await call('DOCTOR', 'put', `${path}/record`, {
      version: visit.medicalRecord.version,
      chiefComplaint: 'Ho',
      illnessHistory: 'Ho khan',
      clinicalFindings: 'Phổi trong',
      diagnosisName: 'Cảm lạnh',
      outcome: 'STABLE_HOME',
    });
    await call('DOCTOR', 'post', `${path}/sign`, {});
    interface Found {
      key: string;
      visitId: string;
      finding: string;
    }
    const mine = (list: Found[]) =>
      list.filter((f) => f.visitId === visit.id).map((f) => f.finding);
    const found = await call<Found[]>(
      'CLINICAL_LEAD',
      'get',
      '/review/findings',
    );
    expect(mine(found)).toEqual(['PATIENT_DETAILS', 'SECTIONS']);
    const key = found.find((f) => f.visitId === visit.id)!.key;
    const look = () =>
      call<Found[]>('CLINICAL_LEAD', 'post', '/review/findings/reviewed', {
        key,
      });
    expect(mine(await look())).toEqual(['SECTIONS']);
    expect(await look()).toBe('REVIEW.GONE');
  });

  it('follows a severe incident until it is closed', async () => {
    const incident = await call<{ id: string }>(
      'NURSE',
      'post',
      '/safety/incidents',
      {
        kind: 'OTHER',
        level: 'G',
        place: 'Phòng tiêm',
        happenedAt: new Date(Date.now() - 1000).toISOString(),
        what: 'Người bệnh ngã khi rời giường',
        action: 'Đỡ dậy, đo mạch',
      },
    );
    interface Row {
      id: string;
      status: string;
    }
    const review = (body: object) =>
      call<Row[]>(
        'CLINICAL_LEAD',
        'patch',
        `/safety/incidents/${incident.id}`,
        { level: 'G', ...body },
      );
    const answers = {
      cause: 'Giường không có thanh chắn',
      prevention: 'Lắp thanh chắn',
      responsibleId: clinic.users.NURSE,
      dueOn: dayFromNow(7),
      close: true,
    };
    expect(await review(answers)).toBe('INCIDENT.CALL_FIRST');
    await call(
      'CLINICAL_LEAD',
      'post',
      `/safety/incidents/${incident.id}/called`,
      { to: 'Sở Y tế', at: new Date().toISOString() },
    );
    expect(await review({ sentOn: today })).toBe('INCIDENT.SENT_BOTH');
    expect(await review(answers)).toBe('INCIDENT.SEND_FIRST');
    const closed = await review({
      ...answers,
      sentOn: today,
      sentTo: 'Sở Y tế',
    });
    expect(closed.find((i) => i.id === incident.id)?.status).toBe('CLOSED');
    expect(await review(answers)).toBe('INCIDENT.CLOSED');
  });

  it('reminds of a notifiable disease once, four hours before the deadline', async () => {
    const visit = await clinic.inTheRoom();
    const detected = Date.now();
    const report = await prisma.diseaseReport.create({
      data: {
        visitId: visit.id,
        code: 'A97',
        name: 'Dengue',
        detectedById: clinic.users.DOCTOR,
        detectedAt: new Date(detected),
      },
    });
    const diseases = clinic.app.get(DiseasesService, { strict: false });
    const reminders = () =>
      prisma.notification.count({
        where: { userId: clinic.users.DOCTOR, code: 'DISEASE_DUE' },
      });
    await diseases.remind(new Date(detected + 19 * HOUR_MS));
    expect(await reminders()).toBe(0);
    const due = new Date(detected + 20 * HOUR_MS + 1000);
    await Promise.all([diseases.remind(due), diseases.remind(due)]);
    expect(await reminders()).toBe(1);
    await prisma.diseaseReport.delete({ where: { id: report.id } });
  });

  it('answers what patients ask about their data, by the clinical lead', async () => {
    const { id: patientProfileId } = await clinic.newPatient();
    interface Row {
      id: string;
      patientProfileId: string;
      dueOn: string;
      status: string;
    }
    const list = await call<Row[]>(
      'CLINICAL_LEAD',
      'post',
      '/compliance/requests',
      {
        patientProfileId,
        kind: 'DELETE',
        detail: 'Xóa số điện thoại cũ',
        receivedOn: dayFromNow(-1),
      },
    );
    const mine = list.find((r) => r.patientProfileId === patientProfileId)!;
    expect(mine.dueOn.slice(0, 10)).toBe(dayFromNow(19));
    const done = () =>
      call<Row[]>(
        'CLINICAL_LEAD',
        'post',
        `/compliance/requests/${mine.id}/done`,
        { status: 'DONE', result: 'Đã xóa' },
      );
    expect(Array.isArray(await done())).toBe(true);
    expect(await done()).toBe('PRIVACY.DONE');
    await prisma.dataRequest.deleteMany({ where: { patientProfileId } });

    // The owner prepares the papers but reads no names
    interface Overview {
      incomplete: { count: number; patients: object[] };
    }
    const owner = await call<Overview>('OWNER', 'get', '/compliance');
    const lead = await call<Overview>('CLINICAL_LEAD', 'get', '/compliance');
    expect(owner.incomplete.count).toBe(lead.incomplete.count);
    expect(owner.incomplete.patients).toEqual([]);
    expect(lead.incomplete.patients.length).toBeGreaterThan(0);
    expect(await call('OWNER', 'get', '/compliance/requests')).toBe(
      'AUTH.PERMISSION_DENIED',
    );
  });
});
