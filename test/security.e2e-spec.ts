import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { RedisService } from '../src/core/redis/redis.service';

describe('Security & OTP Policy (e2e)', () => {
  const PATIENT = 'patient.linh@gmail.com';
  const NOBODY = 'nobody@example.com';
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.listen(0);

    // Redis may still hold a code from a run against another database
    const { id } = await app
      .get(PrismaService, { strict: false })
      .user.findFirstOrThrow({ where: { email: PATIENT } });
    const redis = app.get(RedisService, { strict: false });
    await redis.del(`auth:otp:${id}:PASSWORD_RESET`);
    await redis.del(`auth:otp:cooldown:${id}:PASSWORD_RESET`);
  });

  afterAll(async () => {
    await app.close();
  });

  /** The answer without what differs between any two requests. */
  const send = async (path: string, body: object) => {
    const res = (await request(app.getHttpServer())
      .post(path)
      .send(body)) as request.Response;
    const answer = { ...(res.body as Record<string, unknown>) };
    delete answer.timestamp;
    delete answer.path;
    return { status: res.status, answer: JSON.stringify(answer) };
  };

  it('limits how often somebody can ask for a code, with or without an account', async () => {
    const statuses: number[] = [];
    // The second request for the patient comes too soon, but does not say so
    for (const email of [PATIENT, PATIENT, NOBODY, NOBODY]) {
      statuses.push((await send('/auth/forgot-password', { email })).status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('gives a wrong code the same answer for everybody, five times', async () => {
    const answers: Awaited<ReturnType<typeof send>>[] = [];
    // One after another: Supertest mixes up requests sent at the same time
    for (const email of [PATIENT, NOBODY, PATIENT, NOBODY, PATIENT, NOBODY]) {
      answers.push(
        await send('/auth/verify-reset-otp', { email, code: '000000' }),
      );
    }
    expect(answers[0].status).toBe(400);
    expect(answers[0].answer).toContain('AUTH.VERIFY.INVALID_OTP');
    answers.slice(1, 5).forEach((a) => expect(a).toEqual(answers[0]));
    // Five tries a minute per address, then the rate limit answers
    expect(answers[5].status).toBe(429);
  });

  it.each(['register', 'verify-email', 'resend-otp'])(
    'has no public sign-up: /auth/%s is gone',
    async (path) => {
      const res = (await request(app.getHttpServer())
        .post(`/auth/${path}`)
        .send({ email: 'new@example.com' })) as request.Response;
      expect(res.status).toBe(404);
    },
  );
});
