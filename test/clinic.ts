import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { AccountType, StaffRole } from '@prisma/client';
import * as request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/core/filters/http-exception.filter';
import { PrismaExceptionFilter } from '../src/core/filters/prisma-exception.filter';
import { ValidationPipe } from '../src/core/pipes/validation.pipe';
import { TokenService } from '../src/modules/auth/services/token.service';
import { MailService } from '../src/modules/notifications/mail.service';
import { getClinicDateString } from '../src/common/utils/date.util';
import { removePatients } from './remove-patients';

const DAY_MS = 86_400_000;
export const dayFromNow = (days: number) =>
  getClinicDateString(new Date(Date.now() + days * DAY_MS));

export type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export interface Order {
  id: string;
  progress: string;
  serviceName: string;
}
export interface Charge {
  id: string;
  kind: string;
  status: string;
  amount: number;
}
export interface Visit {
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

/**
 * The whole application with one account per role, and the steps of a visit
 * over HTTP. RUN marks everything it makes, so that close() can remove it.
 */
export async function openClinic(RUN: string) {
  const tokens = {} as Record<StaffRole | 'PATIENT', string>;
  const users = {} as Record<StaffRole, string>;
  let patientCount = 0;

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
  const app: INestApplication<App> = module.createNestApplication();
  app.useGlobalPipes(new ValidationPipe());
  app.useGlobalFilters(new HttpExceptionFilter(), new PrismaExceptionFilter());
  await app.init();
  const prisma = app.get(PrismaService);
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
    const taken = await call<Visit | string>(
      'DOCTOR',
      'post',
      `/visits/${visit.id}/take`,
    );
    if (typeof taken === 'string') throw new Error(`Not taken: ${taken}`);
    return taken;
  };

  const close = async () => {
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
  };

  return {
    app,
    prisma,
    users,
    tokens,
    call,
    newPatient,
    serviceId,
    unpaid,
    pay,
    arrive,
    inTheRoom,
    patientCount: () => patientCount,
    close,
  };
}

export type Clinic = Awaited<ReturnType<typeof openClinic>>;
