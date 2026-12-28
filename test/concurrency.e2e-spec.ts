import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/core/database/prisma/prisma.service';

const REQUESTS = 20;

/**
 * Through the whole API, with the seed data: 20 receptionists press "Book" for
 * the same doctor and time at the same moment. Locks on their own are covered
 * in postgres.e2e-spec.ts.
 */
describe('Concurrency (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const code = `CC${Date.now()}`;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      // All requests come from one address: the rate limit would stop them first
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 0,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.listen(0);
    prisma = moduleFixture.get(PrismaService);
  });

  afterAll(async () => {
    const mine = { patientProfile: { patientCode: { startsWith: code } } };
    await prisma.invoice.deleteMany({ where: { booking: mine } });
    await prisma.booking.deleteMany({ where: mine });
    await prisma.patientProfile.deleteMany({
      where: { patientCode: { startsWith: code } },
    });
    await app.close();
  });

  it('gives out exactly as many places as the time slot has', async () => {
    const slot = await prisma.doctorScheduleSlot.findFirstOrThrow({
      where: {
        date: { gt: new Date() },
        startTime: '09:00',
        doctor: { doctorProfile: { services: { some: {} } } },
      },
      orderBy: { date: 'desc' },
      include: {
        doctor: {
          include: {
            doctorProfile: {
              include: { services: { include: { service: true } } },
            },
          },
        },
      },
    });
    const { service } = slot.doctor.doctorProfile!.services[0];
    const patients = await Promise.all(
      Array.from({ length: REQUESTS }, (_, i) =>
        prisma.patientProfile.create({
          data: {
            fullName: `Bệnh nhân ${i}`,
            patientCode: `${code}-${i}`,
            isGuest: true,
          },
        }),
      ),
    );
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'letan.huong@clinic.com', password: 'receptionist123' })
      .expect(200);
    const { accessToken } = (login.body as { data: { accessToken: string } })
      .data;

    const responses = await Promise.all(
      patients.map((patient) =>
        request(app.getHttpServer())
          .post('/bookings/receptionist')
          .set('Authorization', `Bearer ${accessToken}`)
          .send({
            patientProfileId: patient.id,
            doctorId: slot.doctorId,
            serviceId: service.id,
            bookingDate: slot.date.toISOString().slice(0, 10),
            startTime: slot.startTime,
            isPreBooked: true,
          }),
      ),
    );

    const count = (status: number) =>
      responses.filter((response) => response.status === status).length;
    expect({ created: count(201), refused: count(409) }).toEqual({
      created: service.maxSlotsPerHour,
      refused: REQUESTS - service.maxSlotsPerHour,
    });
    const saved = await prisma.booking.count({
      where: {
        doctorId: slot.doctorId,
        bookingDate: slot.date,
        startTime: slot.startTime,
      },
    });
    expect(saved).toBe(service.maxSlotsPerHour);
  });
});
