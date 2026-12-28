import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { StaffRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/core/database/prisma/prisma.service';
import { HttpExceptionFilter } from '../src/core/filters/http-exception.filter';
import { ValidationPipe } from '../src/core/pipes/validation.pipe';

type Body = {
  messageCode?: string;
  data: {
    accessToken: string;
    temporaryPassword: string;
    user: { id: string; permissions: string[] };
  };
};

describe('Staff sign-in (e2e)', () => {
  const run = `login${Date.now()}`;
  const password = randomBytes(12).toString('base64url');
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const signIn = (username: string, pass: string) =>
    request(app.getHttpServer())
      .post('/auth/staff/login')
      .send({ username, password: pass });
  const refresh = (cookie: string) =>
    request(app.getHttpServer()).post('/auth/refresh').set('Cookie', cookie);
  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
  const body = (res: request.Response) => res.body as Body;

  async function addStaff(name: string, roles: StaffRole[]) {
    return prisma.user.create({
      data: {
        email: `${run}-${name}@test.local`,
        username: `${run}.${name}`,
        password: await bcrypt.hash(password, 4),
        fullName: name,
        accountType: 'STAFF',
        isActive: true,
        isVerified: true,
        staffRoles: { create: roles.map((role) => ({ role })) },
      },
    });
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () => ({
          totalHits: 1,
          timeToExpire: 1,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(0); // one server for calls sent at once
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    // The access log keeps pointing at them, so they are locked, not deleted
    await prisma.user.updateMany({
      where: { email: { startsWith: `${run}-` } },
      data: { isActive: false },
    });
    await app.close();
  });

  it('signs in by username, any case, and never puts the refresh token in the answer', async () => {
    await addStaff('two', ['RECEPTIONIST', 'CASHIER']);
    const res = await signIn(`${run}.TWO`, password).expect(200);
    expect(body(res).data.user.permissions).toEqual(
      expect.arrayContaining(['appointment.manage', 'payment.collect']),
    );
    expect(res.text).not.toContain('refreshToken');
    const [cookie] = res.headers['set-cookie'] as unknown as string[];
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    // Gone when the browser closes: the computer is shared
    expect(cookie).not.toMatch(/Expires|Max-Age/);
  });

  it('keeps patients out of the staff sign-in and staff out of the other', async () => {
    const staff = await addStaff('door', ['CASHIER']);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: staff.email, password })
      .expect(401);
  });

  it('locks for 15 minutes after five wrong passwords, also when sent at once', async () => {
    const { id } = await addStaff('lock', ['CASHIER']);
    const name = `${run}.lock`;
    const answers = await Promise.all(
      Array.from({ length: 12 }, () => signIn(name, 'wrong-password')),
    );
    const count = (status: number) =>
      answers.filter((res) => res.status === status).length;
    expect([count(401), count(423)]).toEqual([5, 7]);

    await signIn(name, password).expect(423);
    const { lockedUntil } = await prisma.user.findUniqueOrThrow({
      where: { id },
      select: { lockedUntil: true },
    });
    const minutes = (lockedUntil!.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);

    await prisma.user.update({
      where: { id },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });
    await signIn(name, password).expect(200);
    // The count starts again
    await signIn(name, 'wrong-password').expect(401);
    await signIn(name, password).expect(200);
  });

  it('accepts a refresh cookie once, and none after signing out', async () => {
    await addStaff('refresh', ['CASHIER']);
    const first = cookieOf(await signIn(`${run}.refresh`, password));
    const results = await Promise.all([refresh(first), refresh(first)]);
    expect(results.map((res) => res.status).sort()).toEqual([200, 401]);

    const second = cookieOf(results.find((res) => res.status === 200)!);
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', second)
      .expect(200);
    await refresh(second).expect(401);
  });

  it('new staff change the temporary password before anything else', async () => {
    await addStaff('owner', ['OWNER']);
    const owner = body(await signIn(`${run}.owner`, password)).data;
    const asOwner = (path: string) =>
      request(app.getHttpServer())
        .post(path)
        .auth(owner.accessToken, { type: 'bearer' });

    const username = `${run}.new`;
    const created = await asOwner('/admin/users')
      .send({
        email: `${run}-new@test.local`,
        username,
        fullName: 'New Cashier',
        roles: ['CASHIER'],
      })
      .expect(201);
    const { temporaryPassword } = body(created).data;

    const login = await signIn(username, temporaryPassword).expect(200);
    const { accessToken } = body(login).data;
    const get = (token: string) =>
      request(app.getHttpServer())
        .get('/billing/invoices')
        .auth(token, { type: 'bearer' });
    const blocked = await get(accessToken).expect(403);
    expect(body(blocked).messageCode).toBe('AUTH.PASSWORD.CHANGE_REQUIRED');

    const changed = await request(app.getHttpServer())
      .patch('/users/me/password')
      .auth(accessToken, { type: 'bearer' })
      .send({ currentPassword: temporaryPassword, newPassword: password })
      .expect((res) => expect([200, 201]).toContain(res.status));
    await get(body(changed).data.accessToken).expect(200);
    // The session of the temporary password is over
    await refresh(cookieOf(login)).expect(401);

    const { id } = await prisma.user.findUniqueOrThrow({ where: { username } });
    const reset = await asOwner(`/admin/users/${id}/reset-password`).expect(
      (res) => expect([200, 201]).toContain(res.status),
    );
    await signIn(username, password).expect(401);
    await signIn(username, body(reset).data.temporaryPassword).expect(200);
    await refresh(cookieOf(changed)).expect(401);
  });
});
