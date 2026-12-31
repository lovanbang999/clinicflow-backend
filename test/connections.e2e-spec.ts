import type { AddressInfo, Server } from 'net';
import * as request from 'supertest';
import { signNotice } from '../src/common/crypto/notice-signature';
import { checkPdf } from '../src/common/crypto/pdf-signature';
import { ConnectionWorker } from '../src/modules/connections/connection-worker';
import { startSimulator } from '../src/simulator/server';
import type { Mode, Service } from '../src/simulator/state';
import { dayFromNow, openClinic } from './clinic';
import type { Clinic, Visit } from './clinic';

/** Everything outside the clinic, played by the simulator in this process. */
const RUN = `conn${Date.now()}`;
const SECRET = `secret-${RUN}`;

interface Job {
  id: string;
  kind: string;
  status: string;
  attempts: number;
  problem: string | null;
  answer: string | null;
}
interface QrPayment {
  id: string;
  code: string;
  status: string;
  amount: number;
  receiptId: string | null;
  problem: string | null;
}

describe('Connections (e2e)', () => {
  let clinic: Clinic;
  let call: Clinic['call'];
  let prisma: Clinic['prisma'];
  let worker: ConnectionWorker;
  let simulator: Awaited<ReturnType<typeof startSimulator>>;
  let medicineId: string;
  const before = { ...process.env };

  beforeAll(async () => {
    simulator = await startSimulator({ port: 0, secret: SECRET, slowMs: 50 });
    Object.assign(process.env, {
      SIMULATOR_URL: simulator.url,
      SIMULATOR_SECRET: SECRET,
      MESSAGE_PROVIDER: 'server',
    });
    clinic = await openClinic(RUN);
    ({ call, prisma } = clinic);
    worker = clinic.app.get(ConnectionWorker, { strict: false });
    await clinic.app.listen(0, '127.0.0.1');
    const server = clinic.app.getHttpServer() as unknown as Server;
    const { port } = server.address() as AddressInfo;
    process.env.PAYMENT_NOTICE_URL = `http://127.0.0.1:${port}/payments/notices`;
    ({ id: medicineId } = await prisma.medicine.create({
      data: { code: RUN, genericName: `Thuốc ${RUN}`, defaultPrice: 2_000 },
    }));
    await prisma.cashShift.create({
      data: {
        number: RUN,
        cashierId: clinic.users.CASHIER,
        openingCash: 0,
        expectedOpening: 0,
      },
    });
  }, 60_000);

  afterAll(async () => {
    await clinic?.close();
    await simulator?.close();
    process.env = before;
  });

  afterEach(async () => {
    for (const service of Object.keys(simulator.state.modes)) {
      simulator.state.modes[service as Service] = 'ok';
    }
    await prisma.visit.updateMany({
      where: { currentDoctorId: clinic.users.DOCTOR, station: 'WITH_DOCTOR' },
      data: { station: 'WAITING_DOCTOR' },
    });
    await prisma.visitDoctor.updateMany({
      where: { doctorId: clinic.users.DOCTOR, status: 'EXAMINING' },
      data: { status: 'WAITING' },
    });
  });

  const behave = (service: Service, mode: Mode) => {
    simulator.state.modes[service] = mode;
  };
  const run = (visitId: string) => worker.run({ visitId });
  /** As if the wait were over. */
  const later = (visitId: string) =>
    prisma.connectionJob.updateMany({
      where: { visitId, status: 'WAITING' },
      data: { nextTryAt: new Date() },
    });
  const jobs = (visitId: string) =>
    prisma.connectionJob.findMany({ where: { visitId } });
  const job = async (visitId: string, kind: string) =>
    (await jobs(visitId)).find((j) => j.kind === kind)!;
  const prescriberCode = (code: string | null) =>
    prisma.user.update({
      where: { id: clinic.users.DOCTOR },
      data: { prescriberCode: code },
    });

  const signed = async () => {
    const visit = await clinic.inTheRoom();
    const path = `/visits/${visit.id}`;
    await call(
      'NURSE',
      'put',
      `/patients/${visit.patientProfileId}/allergies`,
      {
        status: 'NONE',
      },
    );
    await call('DOCTOR', 'put', `${path}/record`, {
      version: visit.medicalRecord.version,
      chiefComplaint: 'Ho 3 ngày',
      illnessHistory: 'Ho khan',
      clinicalFindings: 'Phổi trong',
      diagnosisCode: 'J06',
      diagnosisName: 'Nhiễm khuẩn hô hấp trên cấp',
      treatmentPlan: 'Nghỉ ngơi',
      outcome: 'STABLE_HOME',
    });
    await call('DOCTOR', 'put', `${path}/prescription`, {
      items: [
        {
          medicineId,
          medicineName: `Thuốc ${RUN}`,
          dosage: '1 viên',
          frequency: 'x',
          frequencyCode: 'TWICE_DAILY',
          routeCode: 'ORAL',
          durationDays: 5,
          quantity: 10,
        },
      ],
    });
    const answer = await call<object | string>(
      'DOCTOR',
      'post',
      `${path}/sign`,
      {},
    );
    if (typeof answer === 'string') throw new Error(`Not signed: ${answer}`);
    return visit;
  };
  const file = async (path: string) => {
    const res = await request(clinic.app.getHttpServer())
      .get(path)
      .set('Authorization', `Bearer ${clinic.tokens.DOCTOR}`)
      .buffer()
      .parse((stream, done) => {
        const parts: Buffer[] = [];
        stream.on('data', (part: Buffer) => parts.push(part));
        stream.on('end', () => done(null, Buffer.concat(parts)));
      });
    return res.body as Buffer;
  };
  const check = async (content: Buffer) => {
    const { body } = await request(clinic.app.getHttpServer())
      .post('/connections/check-document')
      .set('Authorization', `Bearer ${clinic.tokens.DOCTOR}`)
      .attach('file', content, 'record.pdf');
    const answer = body as { data?: object; messageCode?: string };
    return answer.data ?? answer.messageCode;
  };

  // ── Signatures and prescriptions ───────────────────────────────────────

  it('puts a signature into the record that shows every later change', async () => {
    await prescriberCode('BS-0001');
    const { id } = await signed();
    await run(id);
    const { documents, jobs: sent } = await call<{
      documents: { id: string; kind: string; signerName: string }[];
      jobs: Job[];
    }>('DOCTOR', 'get', `/visits/${id}/connections`);
    expect(sent.map((j) => j.status)).toEqual(['DONE', 'DONE', 'DONE']);
    expect(documents.map((d) => d.kind).sort()).toEqual([
      'PRESCRIPTION',
      'RECORD',
    ]);

    const record = documents.find((d) => d.kind === 'RECORD')!;
    const pdf = await file(`/visits/${id}/signed-documents/${record.id}`);
    expect(checkPdf(pdf)).toMatchObject({ isIntact: true });
    expect(await check(pdf)).toMatchObject({
      isIntact: true,
      isFromHere: true,
      signerName: 'DOCTOR',
    });
    const changed = Buffer.from(pdf);
    changed[Math.floor(pdf.length * 0.8)] ^= 1;
    expect(await check(changed)).toMatchObject({ isIntact: false });
    expect(await check(Buffer.from('%PDF-1.7 nothing'))).toBe(
      'SIGNED_DOCUMENT.NO_SIGNATURE',
    );
    await expect(
      prisma.signedDocument.update({
        where: { id: record.id },
        data: { signerName: 'Somebody else' },
      }),
    ).rejects.toThrow();
  });

  it('keeps the allergies in a signed record that the doctor knew of', async () => {
    const visit = await signed();
    const paper = () =>
      call<string>('DOCTOR', 'get', `/visits/${visit.id}/document?kind=RECORD`);
    const before = await paper();
    await call(
      'NURSE',
      'put',
      `/patients/${visit.patientProfileId}/allergies`,
      {
        status: 'KNOWN',
        items: [{ substance: 'Penicillin sau khi ký' }],
      },
    );
    expect(before).toContain('Dị ứng');
    expect(await paper()).toBe(before);
  });

  it('signs what is added to a record as a file of its own', async () => {
    const { id } = await signed();
    await run(id);
    const add = (reason: string) =>
      call('DOCTOR', 'post', `/visits/${id}/addenda`, {
        reason,
        content: 'Phổi có ran nhẹ bên phải',
      });
    expect(typeof (await add('Ghi thiếu'))).not.toBe('string');
    expect(typeof (await add('Ghi thêm'))).not.toBe('string');
    await run(id);
    const { documents, jobs: sent } = await call<{
      documents: { id: string; kind: string; refId: string }[];
      jobs: { kind: string; refId: string; status: string }[];
    }>('DOCTOR', 'get', `/visits/${id}/connections`);
    const added = sent.filter((one) => one.kind === 'SIGN_ADDENDUM');
    expect(added.map((one) => one.status)).toEqual(['DONE', 'DONE']);
    const files = documents.filter((one) => one.kind === 'ADDENDUM');
    expect(files.map((one) => one.refId).sort()).toEqual(
      added.map((one) => one.refId).sort(),
    );
    const content = await file(`/visits/${id}/signed-documents/${files[0].id}`);
    expect(await check(content)).toMatchObject({
      isIntact: true,
      isFromHere: true,
    });
    // The record itself was signed once and stays the file it was
    expect(documents.filter((one) => one.kind === 'RECORD')).toHaveLength(1);
  });

  it('sends a prescription once, whatever goes wrong on the way', async () => {
    await prescriberCode('BS-0001');
    behave('prescriptions', 'error');
    const { id } = await signed();
    await run(id);
    const failed = await job(id, 'SEND_PRESCRIPTION');
    expect(failed).toMatchObject({
      status: 'WAITING',
      attempts: 1,
      problem: 'NO_ANSWER',
    });
    // Not again before the wait is over
    expect(failed.nextTryAt.getTime()).toBeGreaterThan(Date.now() + 30_000);
    expect(await run(id)).toBe(0);

    // It arrives, but nobody hears about it
    behave('prescriptions', 'duplicate');
    await later(id);
    await run(id);
    expect(await job(id, 'SEND_PRESCRIPTION')).toMatchObject({
      status: 'WAITING',
      attempts: 2,
    });
    await later(id);
    await run(id);
    const done = await job(id, 'SEND_PRESCRIPTION');
    expect(done).toMatchObject({ status: 'DONE', attempts: 3, problem: null });
    expect(
      Object.keys(simulator.state.prescriptions).filter(
        (code) => code === done.externalRef,
      ),
    ).toHaveLength(1);
  });

  it('is one job for several backends at the same time', async () => {
    await prescriberCode('BS-0001');
    const { id } = await signed();
    const tried = await Promise.all([run(id), run(id), run(id)]);
    expect(tried.reduce((sum, n) => sum + n, 0)).toBe(3);
    expect((await jobs(id)).every((j) => j.attempts === 1)).toBe(true);
  });

  it('says why a prescription was refused, and sends it after the repair', async () => {
    await prescriberCode(null);
    const { id } = await signed();
    await run(id);
    const refused = await job(id, 'SEND_PRESCRIPTION');
    expect(refused).toMatchObject({
      status: 'REFUSED',
      problem: 'NO_PRESCRIBER_CODE',
    });
    const overview = await call<{
      connections: { name: string; mode: string; refused: number }[];
      problems: Job[];
    }>('OWNER', 'get', '/connections');
    expect(overview.problems.map((j) => j.id)).toContain(refused.id);
    expect(
      overview.connections.find((c) => c.name === 'PRESCRIPTION'),
    ).toMatchObject({ mode: 'SIMULATED' });

    const again = `/connections/jobs/${refused.id}/retry`;
    expect(await call('CASHIER', 'post', again)).toBe('CONNECTION.NOT_YOURS');
    await prescriberCode('BS-0001');
    expect(await call('DOCTOR', 'post', again)).toMatchObject({
      status: 'DONE',
      problem: null,
    });
    // Pressed twice: nothing is sent again
    expect(await call('DOCTOR', 'post', again)).toMatchObject({ attempts: 2 });
  });

  it('exports a signed record as a FHIR document whose references all lead somewhere', async () => {
    const visit = await clinic.inTheRoom();
    expect(await call('DOCTOR', 'get', `/visits/${visit.id}/fhir`)).toBe(
      'EMR.NOT_SIGNED',
    );
    await prisma.visit.update({
      where: { id: visit.id },
      data: { station: 'WAITING_DOCTOR' },
    });
    await prisma.visitDoctor.updateMany({
      where: { visitId: visit.id },
      data: { status: 'WAITING' },
    });
    const { id } = await signed();
    const text = (await file(`/visits/${id}/fhir`)).toString();
    const bundle = JSON.parse(text) as {
      type: string;
      entry: { resource: { resourceType: string; id: string } }[];
    };
    expect(bundle.type).toBe('document');
    expect(bundle.entry[0].resource.resourceType).toBe('Composition');
    const known = bundle.entry.map(
      ({ resource }) => `${resource.resourceType}/${resource.id}`,
    );
    expect(new Set(known).size).toBe(known.length);
    const used = [...text.matchAll(/"reference": "([^"]+)"/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(5);
    expect(used.filter((ref) => !known.includes(ref))).toEqual([]);
    expect(known.some((k) => k.startsWith('MedicationRequest/'))).toBe(true);
  });

  // ── Invoices ───────────────────────────────────────────────────────────

  const paidInvoice = async () => {
    const { id } = await clinic.newPatient();
    const visit = await clinic.arrive(id, { urgent: true });
    const paid = await clinic.pay(visit);
    if (typeof paid === 'string') throw new Error(paid);
    const invoice = await call<{ id: string; number: string }>(
      'CASHIER',
      'post',
      '/tax-invoices/single',
      { receiptIds: [paid.receipts[0].id], buyerName: 'Công ty Thử' },
    );
    if (typeof invoice === 'string') throw new Error(invoice);
    return { visitId: visit.id, invoice };
  };
  const invoice = (id: string) =>
    prisma.taxInvoice.findUniqueOrThrow({ where: { id } });

  it('gives an invoice to the provider once and keeps its numbers', async () => {
    behave('invoices', 'duplicate');
    const { visitId, invoice: made } = await paidInvoice();
    const path = `/tax-invoices/${made.id}`;
    expect(await call('CASHIER', 'get', `${path}/file`)).toBe(
      'INVOICE.NOT_SENT',
    );
    await run(visitId);
    expect(await invoice(made.id)).toMatchObject({ status: 'WAITING' });
    await later(visitId);
    await run(visitId);
    const sent = await invoice(made.id);
    expect(sent.status).toBe('SENT');
    expect(sent.officialNumber).toBe(
      simulator.state.invoices[made.number].officialNumber,
    );
    expect(Object.keys(simulator.state.invoices)).toContain(made.number);
    behave('invoices', 'ok');
    expect(await call<string>('CASHIER', 'get', `${path}/document`)).toContain(
      sent.officialNumber!,
    );
  });

  it('replaces an invoice at the provider, in the right order', async () => {
    const { visitId, invoice: first } = await paidInvoice();
    await run(visitId);
    const replaced = await call<{ id: string; number: string }>(
      'CASHIER',
      'post',
      `/tax-invoices/${first.id}/replace`,
      { reason: 'Sai tên công ty', buyerName: 'Công ty Đúng' },
    );
    await run(visitId);
    const { officialNumber } = await invoice(first.id);
    expect(await invoice(replaced.id)).toMatchObject({ status: 'SENT' });
    expect(simulator.state.invoices[replaced.number].xml).toContain(
      `<SHDCLQuan>${officialNumber}</SHDCLQuan>`,
    );
  });

  it('forgets an invoice that was replaced before anybody got it', async () => {
    const { visitId, invoice: first } = await paidInvoice();
    const second = await call<{ id: string; number: string }>(
      'CASHIER',
      'post',
      `/tax-invoices/${first.id}/replace`,
      { reason: 'Sai tên công ty', buyerName: 'Công ty Đúng' },
    );
    await run(visitId);
    expect(simulator.state.invoices[first.number]).toBeUndefined();
    expect(await invoice(second.id)).toMatchObject({ status: 'SENT' });
  });

  // ── QR payments ────────────────────────────────────────────────────────

  const waitingVisit = async () => {
    const { id } = await clinic.newPatient();
    const arrived = await clinic.arrive(id, { urgent: true });
    // Only the cashier sees what is to be paid
    const visit = await call<Visit>('CASHIER', 'get', `/visits/${arrived.id}`);
    const charges = clinic.unpaid(visit);
    return {
      visit,
      body: {
        chargeIds: charges.map((c) => c.id),
        amount: charges.reduce((sum, c) => sum + c.amount, 0),
      },
    };
  };
  const newQr = async () => {
    const { visit, body } = await waitingVisit();
    const payment = await call<QrPayment>(
      'CASHIER',
      'post',
      `/visits/${visit.id}/qr-payments`,
      body,
    );
    if (typeof payment === 'string') throw new Error(payment);
    return { visit, payment, path: `/qr-payments/${payment.id}` };
  };
  const receipts = (visitId: string) =>
    prisma.receipt.count({ where: { visitId } });

  it('makes one receipt when the bank reports the money twice', async () => {
    const { visit, payment, path } = await newQr();
    expect(payment).toMatchObject({ status: 'WAITING', amount: 200_000 });
    behave('payments', 'duplicate');
    const paid = await call<QrPayment>(
      'CASHIER',
      'post',
      `${path}/simulate`,
      {},
    );
    expect(paid.status).toBe('PAID');
    expect(await receipts(visit.id)).toBe(1);
    const { charges, receipts: made } = await call<Visit>(
      'CASHIER',
      'get',
      `/visits/${visit.id}`,
    );
    expect(charges.every((c) => c.status === 'PAID')).toBe(true);
    expect(made[0].id).toBe(paid.receiptId);
  });

  it('believes only a notice with the right signature', async () => {
    const { visit, payment, path } = await newQr();
    const notice = {
      code: payment.code,
      amount: payment.amount,
      bankRef: `FAKE-${RUN}`,
    };
    const send = (timestamp: string, signature: string, body = notice) =>
      request(clinic.app.getHttpServer())
        .post('/payments/notices')
        .set('x-timestamp', timestamp)
        .set('x-signature', signature)
        .send(body);
    const now = String(Date.now());
    const old = String(Date.now() - 3_600_000);
    await request(clinic.app.getHttpServer())
      .post('/payments/notices')
      .send(notice)
      .expect(401);
    await send(now, signNotice(notice, 'wrong', now)).expect(401);
    await send(old, signNotice(notice, SECRET, old)).expect(401);
    await send(now, signNotice(notice, SECRET, now), {
      ...notice,
      bankRef: 'OTHER',
    }).expect(401);
    expect(await call('CASHIER', 'get', path)).toMatchObject({
      status: 'WAITING',
    });
    expect(await receipts(visit.id)).toBe(0);
    await send(now, signNotice(notice, SECRET, now)).expect(200);
    expect(await receipts(visit.id)).toBe(1);
  });

  it('puts money it cannot book on a list for the cashier', async () => {
    const wrong = await newQr();
    await call('CASHIER', 'post', `${wrong.path}/simulate`, {
      amount: 150_000,
    });
    expect(await receipts(wrong.visit.id)).toBe(0);

    // Paid at the desk while the transfer was on its way
    const late = await newQr();
    await clinic.pay(late.visit);
    await call('CASHIER', 'post', `${late.path}/simulate`, {});
    expect(await receipts(late.visit.id)).toBe(1);

    // Paid twice with the same code
    const twice = await newQr();
    await call('CASHIER', 'post', `${twice.path}/simulate`, {});
    await call('CASHIER', 'post', `${twice.path}/simulate`, {});
    expect(await receipts(twice.visit.id)).toBe(1);

    const problems = await call<(QrPayment & { visit: { id: string } })[]>(
      'CASHIER',
      'get',
      '/qr-payments/problems',
    );
    const of = (visitId: string) =>
      problems.filter((p) => p.visit.id === visitId).map((p) => p.problem);
    expect(of(wrong.visit.id)).toEqual(['WRONG_AMOUNT']);
    expect(of(late.visit.id)).toEqual(['NOTHING_DUE']);
    expect(of(twice.visit.id)).toEqual(['PAID_TWICE']);

    const settle = `${wrong.path}/settle`;
    expect(
      await call('CASHIER', 'post', settle, { note: 'Đã trả lại' }),
    ).toMatchObject({ status: 'SETTLED' });
    expect(await call('CASHIER', 'post', settle, { note: 'Lần nữa' })).toBe(
      'QR_PAYMENT.NOT_FOUND',
    );
  });

  it('makes no code for a wrong amount, or without the provider', async () => {
    const { visit, body } = await waitingVisit();
    const path = `/visits/${visit.id}/qr-payments`;
    expect(
      await call('CASHIER', 'post', path, { ...body, amount: body.amount - 1 }),
    ).toBe('BILLING.AMOUNT_CHANGED');
    behave('payments', 'error');
    expect(await call('CASHIER', 'post', path, body)).toBe(
      'QR_PAYMENT.NO_ANSWER',
    );
  });

  // ── Messages ───────────────────────────────────────────────────────────

  it('tells the patient about a new time, if they want to be told', async () => {
    const book = async (
      phone: string,
      allowsReminders: boolean,
      messageChannel: 'SMS' | 'ZALO' = 'SMS',
    ) => {
      const { id } = await clinic.newPatient({ phone });
      await prisma.patientProfile.update({
        where: { id },
        data: { allowsReminders, messageChannel },
      });
      const booking = await prisma.booking.create({
        data: {
          bookingCode: `${RUN}-${phone}`,
          patientProfileId: id,
          doctorId: clinic.users.DOCTOR,
          serviceId: await clinic.serviceId('Khám'),
          bookingDate: new Date(dayFromNow(3)),
          startTime: '09:00',
          endTime: '09:30',
          status: 'CONFIRMED',
        },
      });
      const moved = await call(
        'RECEPTIONIST',
        'put',
        `/appointments/${booking.id}/time`,
        {
          doctorId: clinic.users.DOCTOR,
          date: dayFromNow(4),
          startTime: messageChannel === 'ZALO' ? '11:00' : '10:00',
        },
      );
      if (typeof moved === 'string') throw new Error(moved);
      return booking.bookingCode;
    };
    const phone = `09${String(Date.now()).slice(-8)}`;
    const silent = `08${String(Date.now()).slice(-8)}`;
    const code = await book(phone, true);
    const none = await book(silent, false);
    expect(await prisma.connectionJob.count({ where: { label: none } })).toBe(
      0,
    );
    const message = await prisma.connectionJob.findFirstOrThrow({
      where: { label: code },
    });
    const { text } = message.payload as { text: string };
    expect(text).toContain('10:00');
    const newDay = dayFromNow(4).split('-').reverse().join('/');
    expect(text).toContain(newDay);
    expect(text).not.toMatch(/DOCTOR|Khám|Nguyễn/);
    await worker.run({ id: message.id });
    expect(
      await prisma.connectionJob.findUniqueOrThrow({
        where: { id: message.id },
      }),
    ).toMatchObject({ status: 'DONE', payload: null });
    expect(
      await prisma.simulatedMessage.count({ where: { phone, kind: 'MOVED' } }),
    ).toBe(1);
    const zaloPhone = `07${String(Date.now()).slice(-8)}`;
    const chosen = await prisma.connectionJob.findFirstOrThrow({
      where: { label: await book(zaloPhone, true, 'ZALO') },
    });
    expect(chosen.payload).toMatchObject({
      values: { date: newDay, time: '11:00' },
    });
    await worker.run({ id: chosen.id });
    expect(
      await prisma.simulatedMessage.findMany({ where: { phone: zaloPhone } }),
    ).toMatchObject([{ channel: 'ZALO', kind: 'MOVED' }]);
  });

  it('writes by Zalo if the patient wants it, and by SMS if Zalo cannot', async () => {
    const values = {
      clinic: 'Seedwell Clinic',
      date: '05/01/2027',
      time: '10:00',
      code: 'BK-1',
      phone: '02812345678',
    };
    const send = async (change: object = {}, attempts = 0) => {
      const phone = `07${String(Math.random()).slice(2, 10)}`;
      const { id } = await prisma.connectionJob.create({
        data: {
          kind: 'SEND_MESSAGE',
          refId: `${RUN}-${phone}`,
          label: RUN,
          attempts,
          payload: {
            channel: 'ZALO',
            phone,
            kind: 'MOVED',
            text: 'Lịch hẹn đã chuyển',
            locale: 'vi',
            values,
            validUntil: new Date(Date.now() + 86_400_000).toISOString(),
            ...change,
          },
        },
      });
      await worker.run({ id });
      const { status, externalRef, answer } =
        await prisma.connectionJob.findUniqueOrThrow({ where: { id } });
      const got = await prisma.simulatedMessage.findMany({ where: { phone } });
      return {
        status,
        externalRef,
        answer,
        channels: got.map(({ channel }) => channel),
      };
    };
    expect(await send()).toMatchObject({
      status: 'DONE',
      externalRef: 'ZALO',
      answer: null,
      channels: ['ZALO'],
    });
    // Nothing but the approved gaps gets through
    const bySms = { status: 'DONE', externalRef: 'SMS', channels: ['SMS'] };
    expect(await send({ values: { ...values, name: 'A' } })).toMatchObject(
      bySms,
    );
    behave('zalo', 'refuse');
    expect(await send()).toMatchObject({
      ...bySms,
      answer: 'Zalo: Refused by the simulator',
    });
    // No answer is not a no: it may have arrived. Not for ever, though
    behave('zalo', 'error');
    expect(await send()).toMatchObject({ status: 'WAITING', channels: [] });
    expect(await send({}, 2)).toMatchObject(bySms);
  });

  it('lets a patient choose Zalo, and asks nobody who has not', async () => {
    const { id } = await clinic.newPatient({ phone: '0912345670' });
    const read = () =>
      call<{ messageChannel: string }>(
        'RECEPTIONIST',
        'get',
        `/patients/${id}`,
      );
    expect((await read()).messageChannel).toBe('SMS');
    const put = (messageChannel: string) =>
      call('RECEPTIONIST', 'put', `/patients/${id}`, { messageChannel });
    await put('ZALO');
    expect((await read()).messageChannel).toBe('ZALO');
    await put('FAX');
    expect((await read()).messageChannel).toBe('ZALO');
  });

  it('lets a demo phone in with a fixed code, and nobody else', async () => {
    const demo = `0911${String(Date.now()).slice(-6)}`;
    const other = `0922${String(Date.now()).slice(-6)}`;
    process.env.DEMO_PHONES = demo;
    process.env.DEMO_LOGIN_CODE = '246810';
    const ask = async (phone: string) => {
      const { body } = await request(clinic.app.getHttpServer())
        .post('/auth/phone/code')
        .send({ phone });
      return (body as { data: { demoCode?: string } }).data;
    };
    expect((await ask(demo)).demoCode).toBe('246810');
    expect((await ask(demo)).demoCode).toBe('246810');
    expect(await ask(other)).not.toHaveProperty('demoCode');
    expect(
      await prisma.simulatedMessage.count({ where: { phone: demo } }),
    ).toBe(0);
  });

  it('changes how the simulator behaves, but not in production', async () => {
    await request(clinic.app.getHttpServer())
      .put('/dev/simulator')
      .send({ service: 'invoices', mode: 'refuse' })
      .expect(200);
    expect(simulator.state.modes.invoices).toBe('refuse');
    const { body } = await request(clinic.app.getHttpServer()).get(
      '/dev/simulator',
    );
    const { modes } = (body as { data: { modes: object[] } }).data;
    expect(modes).toHaveLength(6);
    expect(modes).toContainEqual({ service: 'invoices', mode: 'refuse' });
    // Messages inside the app never get to the simulator
    process.env.MESSAGE_PROVIDER = 'simulator';
    const inside = await request(clinic.app.getHttpServer()).get(
      '/dev/simulator',
    );
    expect(JSON.stringify(inside.body)).not.toContain('"service":"messages"');
    process.env.MESSAGE_PROVIDER = 'server';
    const { NODE_ENV } = process.env;
    process.env.NODE_ENV = 'production';
    await request(clinic.app.getHttpServer()).get('/dev/simulator').expect(404);
    process.env.NODE_ENV = NODE_ENV;
  });
});
