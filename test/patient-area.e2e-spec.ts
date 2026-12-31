import * as request from 'supertest';
import { type Clinic, dayFromNow, openClinic, type Visit } from './clinic';

const RUN = `p8${Date.now()}`;
const digits = String(Date.now()).slice(-7);
/** A number nobody has. */
const phoneOf = (n: number) => `09${n}${digits}`;

interface Person {
  id: string;
  linkId: string;
  canOpen: boolean;
  isSelf: boolean;
  status: string;
  patientCode: string | null;
}
interface Appointment {
  id: string;
  isOpen: boolean;
  appointment: string;
  startTime: string;
  cancelReason: string | null;
  request: {
    status: string;
    lastMealAt: string | null;
    items: { id: string; decision: string }[];
  } | null;
}

describe('Patient area (e2e)', () => {
  let clinic: Clinic;
  let call: Clinic['call'];
  let people: Person[];
  const own = () => people.find((p) => p.isSelf)!.id;

  /** Somebody without a session, or with one of their own. */
  const visitor = async <T = Record<string, unknown>>(
    path: string,
    body: object,
    token?: string,
  ): Promise<T> => {
    const req = request(clinic.app.getHttpServer()).post(path);
    if (token) req.set('Authorization', `Bearer ${token}`);
    const res = await req.send(body);
    const answer = res.body as { data?: T; messageCode?: string };
    return (res.status >= 400 ? answer.messageCode : answer.data) as T;
  };
  /** The code from the message that the simulator kept. */
  const codeFor = async (phone: string) => {
    const { text } = await clinic.prisma.simulatedMessage.findFirstOrThrow({
      where: { phone },
      orderBy: { createdAt: 'desc' },
    });
    return /\d{6}/.exec(text)![0];
  };
  const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

  beforeAll(async () => {
    clinic = await openClinic(RUN);
    call = clinic.call;
    people = await call<Person[]>('PATIENT', 'get', '/me/people');
  }, 60_000);

  afterAll(async () => {
    const { prisma } = clinic;
    const mine = {
      OR: [
        { fullName: { contains: RUN } },
        { user: { loginPhone: { endsWith: digits } } },
      ],
    };
    const profiles = await prisma.patientProfile.findMany({ where: mine });
    for (const [i, { id }] of profiles.entries()) {
      await prisma.patientProfile.update({
        where: { id },
        data: { patientCode: `${RUN}-x${i}` },
      });
    }
    await prisma.displayScreen.deleteMany({
      where: { name: { startsWith: RUN } },
    });
    await prisma.dataRequest.deleteMany({
      where: { patientProfile: { patientCode: { startsWith: RUN } } },
    });
    for (const model of ['phoneCode', 'simulatedMessage'] as const) {
      const where = { phone: { endsWith: digits } };
      if (model === 'phoneCode') await prisma.phoneCode.deleteMany({ where });
      else await prisma.simulatedMessage.deleteMany({ where });
    }
    await clinic.close();
  });

  describe('signing in with a phone', () => {
    const phone = phoneOf(1);

    it('makes an account after the code, and signs in to it later', async () => {
      const sent = await visitor('/auth/phone/code', { phone });
      expect(sent).toMatchObject({ isSimulated: true, resendSeconds: 30 });
      expect(JSON.stringify(sent)).not.toContain(phone);
      expect(await visitor('/auth/phone/code', { phone })).toBe(
        'AUTH.PHONE.WAIT',
      );
      const code = await codeFor(phone);
      expect(
        await visitor('/auth/phone/login', { phone, code: wrong(code) }),
      ).toBe('AUTH.PHONE.WRONG_CODE');
      const { ticket } = await visitor<{ ticket: string }>(
        '/auth/phone/login',
        { phone, code },
      );
      // A code works once
      expect(await visitor('/auth/phone/login', { phone, code })).toBe(
        'AUTH.PHONE.CODE_OVER',
      );
      const details = {
        ticket,
        fullName: `Người mới ${RUN}`,
        gender: 'MALE',
        agrees: true,
      };
      expect(
        await visitor('/auth/phone/register', {
          ...details,
          dateOfBirth: '2020-01-01',
        }),
      ).toBe('AUTH.PHONE.TOO_YOUNG');
      const adult = { ...details, dateOfBirth: '1991-02-03' };
      expect(
        await visitor('/auth/phone/register', { ...adult, agrees: false }),
      ).toBe('AUTH.PHONE.AGREE');
      expect(await visitor('/auth/phone/register', adult)).toHaveProperty(
        'accessToken',
      );
      expect(await visitor('/auth/phone/register', adult)).toBe(
        'AUTH.PHONE.CODE_OVER',
      );

      await clinic.prisma.phoneCode.updateMany({
        where: { phone },
        data: { createdAt: new Date(Date.now() - 60_000) },
      });
      // Word for word what a stranger's number is told
      expect(await visitor('/auth/phone/code', { phone })).toEqual(sent);
      expect(
        await visitor('/auth/phone/login', {
          phone,
          code: await codeFor(phone),
        }),
      ).toHaveProperty('user.fullName', details.fullName);
    });

    it('stops after five wrong codes', async () => {
      const other = phoneOf(2);
      await visitor('/auth/phone/code', { phone: other });
      const code = await codeFor(other);
      const answers: unknown[] = [];
      for (let i = 0; i < 5; i++) {
        answers.push(
          await visitor('/auth/phone/login', {
            phone: other,
            code: wrong(code),
          }),
        );
      }
      expect(answers.at(-1)).toBe('AUTH.PHONE.NO_TRIES');
      expect(await visitor('/auth/phone/login', { phone: other, code })).toBe(
        'AUTH.PHONE.NO_TRIES',
      );
    });

    it('lets an old account confirm a number, but not one in use', async () => {
      const confirm = async (number: string) => {
        await clinic.prisma.phoneCode.updateMany({
          where: { phone: number },
          data: { createdAt: new Date(Date.now() - 60_000) },
        });
        await visitor('/auth/phone/code', { phone: number });
        return call('PATIENT', 'post', '/auth/phone/confirm', {
          phone: number,
          code: await codeFor(number),
        });
      };
      expect(await confirm(phone)).toBe('AUTH.PHONE.IN_USE');
      await confirm(phoneOf(3));
      expect(await call('PATIENT', 'get', '/me/account')).toMatchObject({
        loginPhone: phoneOf(3),
      });
    });
  });

  describe('relatives', () => {
    const relative = (more: object) => ({
      fullName: `Người nhà ${RUN}`,
      gender: 'FEMALE',
      dateOfBirth: '1960-01-01',
      relation: 'MOTHER',
      ...more,
    });
    let mother: Person;

    it('can be booked for at once, but their record stays closed', async () => {
      people = await call('PATIENT', 'post', '/me/people', relative({}));
      mother = people.at(-1)!;
      expect(mother).toMatchObject({
        status: 'WAITING',
        canOpen: false,
        patientCode: null,
      });
      const visit = await clinic.arrive(mother.id);
      expect(await call('PATIENT', 'get', `/me/visits/${visit.id}`)).toBe(
        'FAMILY.RECORD_CLOSED',
      );
      expect(
        await call('PATIENT', 'post', '/me/allergies', {
          patientProfileId: mother.id,
          substance: 'Penicillin',
        }),
      ).toBe('BOOKING.ACCESS_FORBIDDEN');
      const booked = await call<Appointment>(
        'PATIENT',
        'post',
        '/me/appointments',
        {
          patientProfileId: mother.id,
          doctorId: clinic.users.DOCTOR,
          date: dayFromNow(4),
          startTime: '09:00',
        },
      );
      expect(booked).toMatchObject({ isOpen: true, appointment: 'BOOKED' });
    });

    it('are opened by the front desk, an adult only in person', async () => {
      const { links } = await call<{ links: { id: string }[] }>(
        'RECEPTIONIST',
        'get',
        '/patients/online',
      );
      expect(links.map((l) => l.id)).toContain(mother.linkId);
      const path = `/patients/family-links/${mother.linkId}/verify`;
      expect(await call('RECEPTIONIST', 'post', path, { note: 'CCCD' })).toBe(
        'FAMILY.MUST_AGREE',
      );
      const decision = { note: 'CCCD', agrees: true };
      await call('RECEPTIONIST', 'post', path, decision);
      expect(await call('RECEPTIONIST', 'post', path, decision)).toBe(
        'FAMILY.HANDLED',
      );
      people = await call('PATIENT', 'get', '/me/people');
      expect(people.find((p) => p.id === mother.id)?.canOpen).toBe(true);
      const visits = await call<{ patientProfileId: string }[]>(
        'PATIENT',
        'get',
        '/me/visits',
      );
      expect(visits.map((v) => v.patientProfileId)).toContain(mother.id);

      people = await call('PATIENT', 'delete', `/me/people/${mother.linkId}`);
      expect(people.map((p) => p.id)).not.toContain(mother.id);
      expect(await call('PATIENT', 'get', '/me/visits')).toEqual([]);
    });
  });

  describe('appointments', () => {
    const at = (days: number, startTime: string) => ({
      doctorId: clinic.users.DOCTOR,
      date: dayFromNow(days),
      startTime,
    });
    const book = (days: number, startTime: string) =>
      call<Appointment>('PATIENT', 'post', '/me/appointments', {
        ...at(days, startTime),
        patientProfileId: own(),
        reason: 'Đau đầu',
      });

    it('can be moved and cancelled until they begin', async () => {
      const { id } = await book(2, '09:00');
      const path = `/me/appointments/${id}`;
      expect(
        await call('PATIENT', 'patch', `${path}/time`, at(3, '10:00')),
      ).toMatchObject({ id, startTime: '10:00' });
      expect(
        await call('PATIENT', 'post', `${path}/cancel`, { reason: 'BUSY' }),
      ).toMatchObject({ appointment: 'CANCELLED', cancelReason: 'BUSY' });
      expect(
        await call('PATIENT', 'post', `${path}/cancel`, { reason: 'BUSY' }),
      ).toBe('BOOKING.TOO_LATE');
    });

    it('of other people do not exist', async () => {
      const { id: patientProfileId } = await clinic.newPatient();
      const { id } = await call<{ id: string }>(
        'RECEPTIONIST',
        'post',
        '/appointments',
        { ...at(2, '11:00'), patientProfileId },
      );
      const path = `/me/appointments/${id}`;
      expect(await call('PATIENT', 'get', path)).toBe('BOOKING.NOT_FOUND');
      expect(
        await call('PATIENT', 'post', `${path}/cancel`, { reason: 'BUSY' }),
      ).toBe('BOOKING.NOT_FOUND');
      expect(
        await call('PATIENT', 'post', '/me/appointments', {
          ...at(2, '15:00'),
          patientProfileId,
        }),
      ).toBe('BOOKING.ACCESS_FORBIDDEN');
    });

    it('for tests on an empty stomach are in the morning', async () => {
      const serviceIds = [
        await clinic.serviceId('Đường huyết đói'),
        await clinic.serviceId('Tổng phân tích tế bào máu'),
      ];
      const ask = (startTime: string) =>
        call('PATIENT', 'post', '/service-requests', {
          ...at(5, startTime),
          serviceIds,
          hasSymptoms: false,
        });
      expect(await ask('15:00')).toBe('REQUEST.MORNING_ONLY');
      await ask('08:30');
      const { upcoming } = await call<{ upcoming: Appointment[] }>(
        'PATIENT',
        'get',
        '/me/appointments',
      );
      const { id, request: asked } = upcoming.find((b) => b.request)!;
      expect(asked!.lastMealAt).not.toBeNull();
      const path = `/me/appointments/${id}`;
      expect(
        await call('PATIENT', 'patch', `${path}/time`, at(5, '15:00')),
      ).toBe('REQUEST.MORNING_ONLY');
      for (const { id: item } of asked!.items) {
        await call('PATIENT', 'delete', `${path}/services/${item}`);
      }
      // Without a service there is nothing left to come for
      expect(await call('PATIENT', 'get', path)).toMatchObject({
        appointment: 'CANCELLED',
        request: { status: 'CANCELLED' },
      });
    });
  });

  describe('the record', () => {
    interface MyVisit {
      now: string | null;
      isSigned: boolean;
      record: { diagnosisName: string } | null;
      results: { id: string; isWithheld: boolean; values?: object[] }[];
      resultsToCome: boolean;
      dueAmount: number;
    }
    const mine = () =>
      call<MyVisit>('PATIENT', 'get', `/me/visits/${visit.id}`);
    let visit: Visit;
    let order: string;

    it('shows where to go today, and nothing the doctor has not signed', async () => {
      visit = await clinic.arrive(own());
      expect(await mine()).toMatchObject({ now: 'PAY_FIRST', record: null });
      await clinic.pay(visit);
      expect(await mine()).toMatchObject({ now: 'VITALS' });
      await call('NURSE', 'put', `/patients/${own()}/allergies`, {
        status: 'NONE',
      });
      await call('RECEPTIONIST', 'patch', `/visits/${visit.id}/priority`, {
        urgent: true,
      });
      visit = await call('DOCTOR', 'post', `/visits/${visit.id}/take`);
      const { orders } = await call<Visit>(
        'DOCTOR',
        'post',
        `/visits/${visit.id}/orders`,
        { items: [{ serviceId: await clinic.serviceId('Đường huyết đói') }] },
      );
      order = orders[0].id;
      const path = `/orders/${order}`;
      await call('TECHNICIAN', 'post', `${path}/sample`);
      await call('TECHNICIAN', 'put', `${path}/result`, {
        values: [{ code: 'GLU', value: 1.9 }],
      });
      await call('TECHNICIAN', 'post', `${path}/called`, {
        to: 'BS trực',
        how: 'Điện thoại',
        readBack: true,
      });
      await call('TECHNICIAN', 'post', `${path}/approve`);
      await call('DOCTOR', 'post', `${path}/acknowledge`, { action: 'Đã xem' });

      visit = await call('DOCTOR', 'get', `/visits/${visit.id}`);
      await call('DOCTOR', 'put', `/visits/${visit.id}/record`, {
        version: visit.medicalRecord.version,
        chiefComplaint: 'Mệt',
        illnessHistory: 'Mệt từ sáng',
        clinicalFindings: 'Tỉnh',
        diagnosisCode: 'E16.2',
        diagnosisName: 'Hạ đường huyết',
        treatmentPlan: 'Nghỉ ngơi',
        advice: 'Ăn đủ bữa',
        outcome: 'STABLE_HOME',
        followUpDate: dayFromNow(5),
      });
      // Back from the laboratory
      await call('DOCTOR', 'post', `/visits/${visit.id}/take`);
      const before = await mine();
      expect(before).toMatchObject({ record: null, results: [] });
      expect(before.resultsToCome).toBe(true);
      expect(JSON.stringify(before)).not.toContain('Hạ đường huyết');
      expect(await call('PATIENT', 'get', '/me/results')).toEqual([]);
    });

    it('holds back a critical result until the doctor has explained it', async () => {
      expect(
        await call('DOCTOR', 'post', `/visits/${visit.id}/sign`, {}),
      ).toHaveProperty('id');
      const signed = await mine();
      expect(signed.record?.diagnosisName).toBe('Hạ đường huyết');
      expect(signed.results).toHaveLength(1);
      expect(signed.results[0].isWithheld).toBe(true);
      expect(signed.results[0].values).toBeUndefined();
      const document = (kind: string) =>
        call<string>(
          'PATIENT',
          'get',
          `/visits/${visit.id}/document?kind=${kind}`,
        );
      expect(await document('SUMMARY')).toBe('EMR.EXPLAIN_FIRST');

      await call('DOCTOR', 'put', `/orders/${order}/explanation`, {
        explanation: 'Do nhịn ăn quá lâu',
      });
      const explained = await mine();
      expect(explained.results[0]).toMatchObject({
        isWithheld: false,
        explanation: 'Do nhịn ăn quá lâu',
      });
      expect(explained.resultsToCome).toBe(false);
      expect(await document('SUMMARY')).toContain('Hạ đường huyết');
      // What the patient has read stays as it is
      expect(
        await call('DOCTOR', 'put', `/orders/${order}/explanation`, {
          explanation: 'Lời khác',
        }),
      ).toBe('VISIT.ENDED');
      const { notifications } = await call<{
        notifications: { code: string }[];
      }>('PATIENT', 'get', '/notifications/me');
      const codes = notifications.map((n) => n.code);
      expect(codes).toEqual(
        expect.arrayContaining(['VISIT_FINISHED', 'RESULT_NEW']),
      );
    });

    it('sums it up on the first page', async () => {
      const home = await call<{
        here: { id: string }[];
        followUps: { visitId: string; price: number | null }[];
      }>('PATIENT', 'get', '/me/home');
      expect(home.here.map((v) => v.id)).toEqual([visit.id]);
      expect(home.followUps.map((f) => f.visitId)).toEqual([visit.id]);
    });

    it('keeps an allergy the patient reports until somebody confirms it', async () => {
      await call('PATIENT', 'post', '/me/allergies', {
        patientProfileId: own(),
        substance: 'Tôm',
        reaction: 'Nổi mẩn',
      });
      const { people: rows } = await call<{
        people: { allergyStatus: string; allergyList: object[] }[];
      }>('PATIENT', 'get', '/me/medicines');
      expect(rows[0]).toMatchObject({
        allergyStatus: 'KNOWN',
        allergyList: [{ substance: 'Tôm', needsConfirming: true }],
      });
    });

    it('lists what was paid, with its receipt', async () => {
      const list = () =>
        call<{ due: number; paid: number; receipts: { id: string }[] }[]>(
          'PATIENT',
          'get',
          '/me/invoices',
        );
      const [before] = await list();
      expect(before.due).toBeGreaterThan(0);
      await clinic.pay(visit);
      const [after] = await list();
      expect(after).toMatchObject({ due: 0, paid: before.paid + before.due });
      expect(
        await call<string>(
          'PATIENT',
          'get',
          `/me/receipts/${after.receipts[0].id}/print`,
        ),
      ).toContain('<html');

      const stranger = await clinic.newPatient();
      const theirs = await clinic.arrive(stranger.id);
      await clinic.pay(theirs);
      const { receipts } = await call<Visit>(
        'CASHIER',
        'get',
        `/visits/${theirs.id}`,
      );
      expect(
        await call('PATIENT', 'get', `/me/receipts/${receipts[0].id}/print`),
      ).toBe('BILLING.RECEIPT_NOT_FOUND');
    });
  });

  it('keeps every yes and no, and takes requests about the data', async () => {
    const consents = (allowsReminders: boolean) =>
      call('PATIENT', 'put', '/me/consents', {
        allowsReminders,
        allowsStatistics: false,
      });
    await consents(true);
    await consents(false);
    await consents(false);
    const kept = await clinic.prisma.consent.findMany({
      where: { patientProfileId: own(), purpose: 'REMINDERS' },
      orderBy: { createdAt: 'asc' },
    });
    expect(kept.map((c) => c.given)).toEqual([true, false]);

    const account = await call<{
      requests: { kind: string }[];
      openedBy: { by: string; roles: string[] }[];
    }>('PATIENT', 'post', '/me/data-requests', {
      kind: 'COPY',
      detail: 'Xin bản sao hồ sơ',
    });
    expect(account.requests).toMatchObject([{ kind: 'COPY' }]);
    // The doctor of the visit above is in the list, the patient is not
    expect(account.openedBy.flatMap((l) => l.roles)).toContain('DOCTOR');
    expect(account.openedBy.map((l) => l.by)).not.toContain('Người đặt trước');
  });

  it('shows numbers in the waiting room, and never a full name', async () => {
    const server = clinic.app.getHttpServer();
    const board = (key: string) =>
      request(server).get('/displays/board').set('x-display-key', key);
    const { code, screens } = await call<{
      code: string;
      screens: { id: string; name: string }[];
    }>('RECEPTIONIST', 'post', '/displays', { name: `${RUN} sảnh` });
    expect((await board('guess')).status).toBe(401);
    const { key } = await visitor<{ key: string }>('/displays/open', { code });
    expect(await visitor('/displays/open', { code })).toBe('DISPLAY.CODE');

    const room = await clinic.prisma.room.findFirstOrThrow();
    await clinic.prisma.doctorProfile.update({
      where: { userId: clinic.users.DOCTOR },
      data: { roomId: room.id },
    });
    const { id } = await clinic.newPatient();
    const visit = await clinic.arrive(id, { urgent: true });
    const res = await board(key);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain(visit.code.split('-').at(-1));
    expect(JSON.stringify(res.body)).not.toContain('Nguyễn Thị Thử');
    expect(JSON.stringify(res.body)).not.toContain('DOCTOR');

    const screen = screens.find((s) => s.name.startsWith(RUN))!;
    await call('RECEPTIONIST', 'post', `/displays/${screen.id}/code`);
    expect((await board(key)).status).toBe(401);
  });
});
