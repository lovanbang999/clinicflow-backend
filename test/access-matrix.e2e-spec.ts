import { INestApplication, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import {
  DiscoveryModule,
  DiscoveryService,
  MetadataScanner,
} from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import {
  AccountType,
  BookingStatus,
  InvoiceStatus,
  InvoiceType,
  OrderProgress,
  PerformerType,
  ServiceOrderStatus,
  StaffRole,
  VisitStation,
  VisitStep,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { MessageCodes } from '../src/common/constants/message-codes.const';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public.decorator';
import { PERMISSIONS_KEY } from '../src/common/permissions/require-permission.decorator';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/core/filters/http-exception.filter';
import { PrismaExceptionFilter } from '../src/core/filters/prisma-exception.filter';
import { ValidationPipe } from '../src/core/pipes/validation.pipe';
import { MailService } from '../src/modules/notifications/mail.service';
import { TokenService } from '../src/modules/auth/services/token.service';

/**
 * Every endpoint, called as every role. access-matrix.txt is the agreed list of
 * who may call what: a change to it shows up in the review.
 */
const RUN = `matrix${Date.now()}`;
const ROLES = Object.values(StaffRole);
const LETTER: Record<StaffRole, string> = {
  RECEPTIONIST: 'R',
  CASHIER: 'C',
  NURSE: 'N',
  DOCTOR: 'D',
  TECHNICIAN: 'T',
  PHARMACIST: 'P',
  CLINICAL_LEAD: 'L',
  OWNER: 'O',
};
/** Written into the test record. A response that holds one has leaked that field. */
const SECRET = {
  diagnosis: 'MARK-DIAGNOSIS',
  vitals: 'MARK-VITALS',
  allergy: 'MARK-ALLERGY',
  result: 'MARK-RESULT',
  prescription: 'MARK-DOSAGE',
  contact: '0977123123',
  money: '7654321',
};
type Kind = keyof typeof SECRET;

/** The table of PLAN.md, ROLE-03: which of these a role may ever receive. */
const MAY_SEE: Record<StaffRole, Kind[]> = {
  RECEPTIONIST: ['contact'],
  CASHIER: ['money'],
  NURSE: ['vitals', 'allergy'],
  // The doctor in this test does not treat the patient
  DOCTOR: [],
  TECHNICIAN: ['result'],
  PHARMACIST: ['allergy', 'prescription'],
  CLINICAL_LEAD: [
    'diagnosis',
    'vitals',
    'allergy',
    'result',
    'prescription',
    'contact',
  ],
  // Totals only, never the bill of one patient
  OWNER: [],
};

/** Sums over all patients, for the owner. */
const TOTALS = ['/management/overview'];

interface Route {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  permissions?: string[];
  isPublic: boolean;
}

describe('Who may call what (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let routes: Route[];
  const tokens = {} as Record<
    StaffRole | 'PATIENT' | 'TREATING' | 'OTHER_PATIENT',
    string
  >;
  const ids = {} as Record<
    | 'patient'
    | 'patientUser'
    | 'doctor'
    | 'booking'
    | 'visit'
    | 'record'
    | 'labOrder'
    | 'serviceOrder'
    | 'invoice',
    string
  >;
  const file = `${randomBytes(16).toString('hex')}.png`;

  const call = (route: Pick<Route, 'method' | 'path'>, token?: string) => {
    const req = request(app.getHttpServer())[route.method](route.path);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const codeOf = (res: request.Response) =>
    (res.body as { messageCode?: string }).messageCode;

  function readRoutes(): Route[] {
    const scanner = new MetadataScanner();
    return app
      .get(DiscoveryService, { strict: false })
      .getControllers()
      .flatMap(({ instance }) => {
        const prototype = Object.getPrototypeOf(instance) as object;
        const type = prototype.constructor;
        const read = <T>(key: string, target: object) =>
          Reflect.getMetadata(key, target) as T | undefined;
        return scanner.getAllMethodNames(prototype).flatMap((name) => {
          const handler = (prototype as Record<string, object>)[name];
          const method = read<RequestMethod>(METHOD_METADATA, handler);
          if (method === undefined) return [];
          const path = [type, handler]
            .map((target) => read<string>(PATH_METADATA, target) ?? '')
            .join('/')
            .replace(/\/+/g, '/')
            .replace(/\/$/, '');
          return [
            {
              method: RequestMethod[method].toLowerCase() as Route['method'],
              path: `/${path}`.replace('//', '/'),
              permissions:
                read<string[]>(PERMISSIONS_KEY, handler) ??
                read<string[]>(PERMISSIONS_KEY, type),
              isPublic:
                (read<boolean>(IS_PUBLIC_KEY, handler) ??
                  read<boolean>(IS_PUBLIC_KEY, type)) === true,
            },
          ];
        });
      })
      .sort((a, b) =>
        `${a.path} ${a.method}` < `${b.path} ${b.method}` ? -1 : 1,
      );
  }

  /** The path with the ids of the other patient's visit. */
  function withRealIds(path: string): string {
    const own: [RegExp, string][] = [
      [/^\/me\/visits\/:id/, ids.visit],
      [/^\/me\/appointments\/:id/, ids.booking],
      [/^\/(bookings|queue)\/.*:(id|bookingId)/, ids.booking],
      [/^\/lab-orders\/booking\/:id/, ids.booking],
      [/^\/lab-orders\/:id/, ids.labOrder],
      [/^\/visit-service-orders\/:id/, ids.serviceOrder],
      [/^(\/visits)?\/orders\/:orderId/, ids.serviceOrder],
      [/^\/patients\/:id/, ids.patient],
      [/:visitId/, ids.visit],
      [/^\/visits\/:id/, ids.visit],
      [/:patientId\/allergies/, ids.patient],
      [/^\/billing\/invoices\/:id/, ids.invoice],
      [/^\/(admin\/patients|users\/receptionist\/patients)\/:id/, ids.patient],
      [/^\/admin\/users\/:id/, ids.patientUser],
      [/:bookingId/, ids.booking],
      [/:patientProfileId/, ids.patient],
      [/:doctorId/, ids.doctor],
      [/:vsoId/, ids.serviceOrder],
      [/:name/, file],
    ];
    const id = own.find(([pattern]) => pattern.test(path))?.[1] ?? randomUUID();
    return path
      .replace(/:(date)\b/g, '2031-04-04')
      .replace(/:(dayOfWeek)\b/g, 'MONDAY')
      .replace(/:\w+/, id)
      .replace(/:\w+/g, () => randomUUID());
  }

  async function addAccount(name: string, roles: StaffRole[]) {
    const user = await prisma.user.create({
      data: {
        email: `${RUN}-${name}@test.local`.toLowerCase(),
        password: 'x',
        fullName: name,
        isVerified: true,
        isActive: true,
        accountType: AccountType.STAFF,
        username: `${RUN}-${name}`.toLowerCase(),
        staffRoles: { create: roles.map((role) => ({ role })) },
      },
    });
    return user.id;
  }

  async function addPatient(name: string) {
    const user = await prisma.user.create({
      data: {
        email: `${RUN}-${name}@test.local`,
        password: 'x',
        fullName: name,
        phone: name === 'patient' ? SECRET.contact : null,
        isVerified: true,
        isActive: true,
        patientProfile: {
          create: {
            fullName: `Người bệnh ${name}`,
            patientCode: `${RUN}-${name}`,
            phone: name === 'patient' ? SECRET.contact : null,
            allergies: SECRET.allergy,
            chronicConditions: SECRET.diagnosis,
            familyHistory: SECRET.diagnosis,
            bloodType: SECRET.vitals,
          },
        },
      },
      include: { patientProfile: true },
    });
    return { userId: user.id, profileId: user.patientProfile!.id };
  }

  async function addVisit(technicianId: string) {
    const service = await prisma.service.findFirstOrThrow({
      where: { isActive: true },
    });
    const today = new Date(new Date().toISOString().slice(0, 10));
    const booking = await prisma.booking.create({
      data: {
        patientProfileId: ids.patient,
        doctorId: ids.doctor,
        serviceId: service.id,
        bookingCode: RUN,
        bookingDate: today,
        startTime: '08:00',
        status: BookingStatus.IN_PROGRESS,
        doctorNotes: SECRET.diagnosis,
        queueRecord: {
          create: {
            doctorId: ids.doctor,
            queueDate: today,
            queuePosition: 9000,
          },
        },
      },
    });
    ids.booking = booking.id;
    const link = { bookingId: booking.id, patientProfileId: ids.patient };
    const visit = await prisma.visit.create({
      data: {
        ...link,
        code: RUN,
        doctorId: ids.doctor,
        currentDoctorId: ids.doctor,
        visitDate: today,
        station: VisitStation.WITH_DOCTOR,
        doctors: { create: { doctorId: ids.doctor, role: 'IN_CHARGE' } },
        charges: {
          create: {
            kind: 'CONSULTATION',
            name: 'Khám',
            listPrice: Number(SECRET.money),
            amount: Number(SECRET.money),
          },
        },
      },
    });
    ids.visit = visit.id;
    const record = await prisma.medicalRecord.create({
      data: {
        ...link,
        visitId: visit.id,
        doctorId: ids.doctor,
        visitStep: VisitStep.DIAGNOSED,
        bloodPressure: SECRET.vitals,
        chiefComplaint: SECRET.diagnosis,
        clinicalFindings: SECRET.diagnosis,
        doctorNotes: SECRET.diagnosis,
        medicalHistory: SECRET.diagnosis,
        diagnosisName: SECRET.diagnosis,
        treatmentPlan: SECRET.diagnosis,
        followUpNote: SECRET.diagnosis,
        allergies: SECRET.allergy,
        prescription: {
          create: {
            patientProfileId: ids.patient,
            doctorId: ids.doctor,
            notes: SECRET.prescription,
            items: {
              create: {
                medicineName: 'Paracetamol',
                dosage: SECRET.prescription,
                frequency: SECRET.prescription,
                instructions: SECRET.prescription,
                quantity: 10,
              },
            },
          },
        },
      },
    });
    ids.record = record.id;
    const test = {
      ...link,
      visitId: visit.id,
      medicalRecordId: record.id,
      serviceId: service.id,
      serviceName: 'Công thức máu',
      performerType: PerformerType.TECHNICIAN,
      orderedBy: ids.doctor,
    };
    const labOrder = await prisma.visitServiceOrder.create({
      data: {
        ...test,
        status: ServiceOrderStatus.COMPLETED,
        progress: OrderProgress.APPROVED,
        performedBy: technicianId,
        resultById: technicianId,
        resultText: SECRET.result,
        abnormalNote: SECRET.result,
        resultFileUrl: `/lab-files/${file}`,
      },
    });
    ids.labOrder = labOrder.id;
    await prisma.visitServiceOrder.create({
      data: { ...test, status: ServiceOrderStatus.PAID },
    });
    const serviceOrder = await prisma.visitServiceOrder.create({
      data: {
        ...link,
        visitId: visit.id,
        medicalRecordId: record.id,
        serviceId: service.id,
        orderedBy: ids.doctor,
        status: ServiceOrderStatus.COMPLETED,
        resultText: SECRET.result,
        specialistNote: SECRET.result,
        findings: { note: SECRET.result },
      },
    });
    ids.serviceOrder = serviceOrder.id;
    const invoice = await prisma.invoice.create({
      data: {
        ...link,
        invoiceNumber: RUN,
        invoiceType: InvoiceType.CONSULTATION,
        status: InvoiceStatus.OPEN,
        subtotal: SECRET.money,
        totalAmount: SECRET.money,
        items: {
          create: {
            itemName: 'Khám',
            unitPrice: SECRET.money,
            totalPrice: SECRET.money,
          },
        },
      },
    });
    ids.invoice = invoice.id;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    })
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
            // A "then" would make Nest wait for it as if it were a promise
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
    routes = readRoutes();

    const tokenService = app.get(TokenService, { strict: false });
    const sign = async (id: string, accountType: AccountType) =>
      (await tokenService.generateTokenPair({ id, email: id, accountType }))
        .accessToken;

    let technicianId = '';
    for (const role of ROLES) {
      const id = await addAccount(role, [role]);
      if (role === StaffRole.TECHNICIAN) technicianId = id;
      tokens[role] = await sign(id, AccountType.STAFF);
    }
    ids.doctor = await addAccount('treating', [StaffRole.DOCTOR]);
    tokens.TREATING = await sign(ids.doctor, AccountType.STAFF);
    const patient = await addPatient('patient');
    ids.patient = patient.profileId;
    ids.patientUser = patient.userId;
    tokens.PATIENT = await sign(patient.userId, AccountType.PATIENT);
    const other = await addPatient('other');
    tokens.OTHER_PATIENT = await sign(other.userId, AccountType.PATIENT);
    await addVisit(technicianId);
  }, 60_000);

  afterAll(async () => {
    // The access log keeps the accounts it mentions, so those stay, switched off
    const visit = { bookingId: ids.booking };
    await prisma.invoice.deleteMany({ where: visit });
    await prisma.visitServiceOrder.deleteMany({ where: visit });
    await prisma.prescription.deleteMany({ where: { medicalRecord: visit } });
    await prisma.medicalRecord.deleteMany({ where: visit });
    await prisma.chargeItem.deleteMany({ where: { visit } });
    await prisma.visit.deleteMany({ where: visit });
    await prisma.booking.deleteMany({ where: { id: ids.booking } });
    await prisma.user.updateMany({
      where: { email: { startsWith: RUN } },
      data: { isActive: false },
    });
    await app.close();
  });

  it('lets nobody forget to declare who may call an endpoint', () => {
    expect(routes.length).toBeGreaterThan(100);
    const undeclared = routes.filter(
      (route) => !route.isPublic && !route.permissions?.length,
    );
    expect(undeclared).toEqual([]);
  });

  it('answers each role as agreed in access-matrix.txt', async () => {
    const lines: string[] = [];
    const wrong: string[] = [];
    for (const route of routes) {
      const name = `${route.method.toUpperCase().padEnd(6)} ${route.path}`;
      if (route.isPublic) {
        lines.push(`public     ${name}`);
        continue;
      }
      // Ids that do not exist: whoever is let in changes nothing
      const path = route.path
        .replace(':dayOfWeek', 'MONDAY')
        .replace(':date', '2031-04-04')
        .replace(/:\w+/g, () => randomUUID());
      const anonymous = await call({ ...route, path });
      if (anonymous.status !== 401) {
        wrong.push(`${name}: ${anonymous.status} without signing in`);
      }

      const allowed = async (token: string) => {
        const res = await call({ ...route, path }, token);
        if (res.status >= 500 || res.status === 401) {
          wrong.push(`${name}: ${res.status} ${JSON.stringify(res.body)}`);
        }
        return !(
          res.status === 403 && codeOf(res) === MessageCodes.PERMISSION_DENIED
        );
      };
      let who = '';
      for (const role of ROLES) {
        who += (await allowed(tokens[role])) ? LETTER[role] : '.';
      }
      who += (await allowed(tokens.PATIENT)) ? ' +' : ' .';
      lines.push(`${who} ${name}`);
    }
    expect(wrong).toEqual([]);

    const agreed = readFileSync(join(__dirname, 'access-matrix.txt'), 'utf8')
      .split('\n')
      .filter((line) => line && !line.startsWith('#'));
    expect(lines).toEqual(agreed);
  }, 300_000);

  describe('with the ids of a patient who is not theirs', () => {
    const readable = () =>
      routes.filter((route) => route.method === 'get' && !route.isPublic);

    const leaks = async (token: string, allowed: Kind[]) => {
      const found: string[] = [];
      const seen = new Set<Kind>();
      for (const route of readable()) {
        const res = await call(
          { method: 'get', path: withRealIds(route.path) },
          token,
        ).query(route.path === '/queue' ? { limit: 100 } : {});
        // A refused session would hide every leak
        expect([route.path, res.status]).not.toEqual([route.path, 401]);
        const text = JSON.stringify(res.body) + (res.text ?? '');
        for (const kind of Object.keys(SECRET) as Kind[]) {
          if (!text.includes(SECRET[kind])) continue;
          // The one unpaid bill of the day is also the total of the day
          if (kind === 'money' && TOTALS.includes(route.path)) continue;
          seen.add(kind);
          if (!allowed.includes(kind)) {
            found.push(`${kind} in GET ${route.path}`);
          }
        }
      }
      return { found, seen: [...seen].sort() };
    };

    it.each(ROLES)(
      '%s receives only what the role may see',
      async (role) => {
        expect(await leaks(tokens[role], MAY_SEE[role])).toEqual({
          found: [],
          // And does receive that: the marks are really in the answers
          seen: [...MAY_SEE[role]].sort(),
        });
      },
      60_000,
    );

    it('another patient receives nothing', async () => {
      // Their own profile holds the same allergy and history marks
      const own: Kind[] = ['allergy', 'vitals', 'diagnosis'];
      const { found } = await leaks(tokens.OTHER_PATIENT, own);
      expect(found).toEqual([]);
      for (const path of [
        `/bookings/${ids.booking}`,
        `/lab-orders/booking/${ids.booking}`,
        `/lab-orders/${ids.labOrder}`,
        `/billing/invoices/${ids.invoice}`,
        `/billing/invoices/booking/${ids.booking}`,
        `/lab-files/${file}`,
      ]) {
        const res = await call({ method: 'get', path }, tokens.OTHER_PATIENT);
        expect([path, res.status]).toEqual([path, 403]);
      }
    }, 60_000);

    it('the treating doctor and the patient do receive the record', async () => {
      const doctor = await call(
        { method: 'get', path: `/medical-records/${ids.booking}/results` },
        tokens.TREATING,
      );
      expect(doctor.status).toBe(200);
      const text = JSON.stringify(doctor.body);
      for (const kind of [
        'diagnosis',
        'vitals',
        'allergy',
        'result',
        'prescription',
      ] as const) {
        expect(text).toContain(SECRET[kind]);
      }
      const patient = await call(
        { method: 'get', path: `/me/visits/${ids.visit}` },
        tokens.PATIENT,
      );
      // Nobody has signed this record: the patient learns that they were here
      expect(patient.status).toBe(200);
      for (const kind of ['diagnosis', 'result', 'prescription'] as const) {
        expect(JSON.stringify(patient.body)).not.toContain(SECRET[kind]);
      }
    });

    it('a doctor cannot read or change the visit of a colleague', async () => {
      const visit = `/medical-records/${ids.booking}`;
      const attempts: [Route['method'], string, object?][] = [
        ['get', `/bookings/${ids.booking}`],
        ['get', `/queue/booking/${ids.booking}`],
        ['get', `${visit}/results`],
        ['get', `${visit}/prescription`],
        ['get', `/medical-records/patient/${ids.patient}/history`],
        ['get', `/lab-orders/${ids.labOrder}`],
        ['get', `/lab-orders/booking/${ids.booking}`],
        ['get', `/visit-service-orders/${ids.serviceOrder}`],
        ['get', `/lab-files/${file}`],
        ['patch', `${visit}/symptoms`, { chiefComplaint: 'x' }],
        [
          'patch',
          `${visit}/diagnose`,
          { diagnosisCode: 'J00', diagnosisName: 'x' },
        ],
        ['patch', `/bookings/${ids.booking}/start`],
        ['patch', `/bookings/${ids.booking}/no-show`],
        ['patch', `/bookings/${ids.booking}/complete`, { doctorNotes: 'x' }],
        ['patch', `/lab-orders/${ids.labOrder}/result`, { resultText: 'x' }],
        ['delete', `/lab-orders/${ids.labOrder}`],
        ['post', `${visit}/print`],
        ['get', `/visits/${ids.visit}`],
        ['put', `/visits/${ids.visit}/vitals`, { heartRate: 80 }],
        ['patch', `/visits/${ids.visit}/priority`, { urgent: true }],
        ['post', `/visits/${ids.visit}/take`],
        ['put', `/visits/${ids.visit}/record`, { chiefComplaint: 'x' }],
        ['post', `/visits/${ids.visit}/leave`, { reason: 'x' }],
        ['post', `/visits/${ids.visit}/sign`, {}],
        ['post', `/visits/orders/${ids.serviceOrder}/decline`, { reason: 'x' }],
        ['get', `/patients/${ids.patient}/allergies`],
      ];
      for (const [method, path, body] of attempts) {
        const res = await call({ method, path }, tokens.DOCTOR).send(body);
        expect([method, path, res.status]).toEqual([method, path, 403]);
      }
      const refused = await prisma.auditLog.count({
        where: { patientProfileId: ids.patient, action: 'RECORD_DENIED' },
      });
      expect(refused).toBeGreaterThan(attempts.length / 2);
    });

    it('emergency access opens the record for 60 minutes, and is reviewed', async () => {
      const history = {
        method: 'get',
        path: `/medical-records/patient/${ids.patient}/history`,
      } as const;
      const open = (reason: string) =>
        call({ method: 'post', path: '/access/emergency' }, tokens.DOCTOR).send(
          { patientProfileId: ids.patient, reason },
        );

      expect((await open('  ')).status).toBe(400);
      const opened = await open('Người bệnh ngất ở sảnh chờ');
      expect(opened.status).toBe(201);
      expect((await call(history, tokens.DOCTOR)).status).toBe(200);
      // Reading is not writing
      const edit = await call(
        { method: 'patch', path: `/medical-records/${ids.booking}/symptoms` },
        tokens.DOCTOR,
      ).send({ chiefComplaint: 'x' });
      expect(edit.status).toBe(403);

      const access = await prisma.emergencyAccess.findFirstOrThrow({
        where: { patientProfileId: ids.patient },
      });
      const minutes = (access.expiresAt.getTime() - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(58);
      expect(minutes).toBeLessThanOrEqual(60);

      const review = {
        method: 'patch',
        path: `/access/emergency/${access.id}/review`,
      } as const;
      expect((await call(review, tokens.DOCTOR).send({})).status).toBe(403);
      expect((await call(review, tokens.CLINICAL_LEAD).send({})).status).toBe(
        200,
      );

      await prisma.emergencyAccess.update({
        where: { id: access.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await call(history, tokens.DOCTOR)).status).toBe(403);
      await prisma.emergencyAccess.delete({ where: { id: access.id } });
    });

    it('writes down who read the record, and the log cannot be changed', async () => {
      const entry = await prisma.auditLog.findFirstOrThrow({
        where: {
          actorId: ids.doctor,
          patientProfileId: ids.patient,
          action: 'RECORD_VIEW',
        },
      });
      expect(entry).toMatchObject({ actorRoles: 'DOCTOR' });
      expect(entry.ipAddress).toBeTruthy();

      const change = { where: { id: entry.id } };
      await expect(
        prisma.auditLog.update({ ...change, data: { action: 'X' } }),
      ).rejects.toThrow('append-only');
      await expect(prisma.auditLog.delete(change)).rejects.toThrow(
        'append-only',
      );
    });
  });
});
