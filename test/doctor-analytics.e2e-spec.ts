import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';

interface AuthResponse {
  success: boolean;
  data: { accessToken: string };
}

interface ApiResponse {
  success: boolean;
  data: unknown;
}

describe('Doctor analytics (e2e)', () => {
  let app: INestApplication<App>;
  let doctorToken: string;
  let patientToken: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    const login = async (email: string, password: string) => {
      const res = await request(app.getHttpServer())
        .post(
          email.endsWith('@clinic.com') ? '/auth/staff/login' : '/auth/login',
        )
        .send(
          email.endsWith('@clinic.com')
            ? { username: email.split('@')[0], password }
            : { email, password },
        );
      return (res.body as AuthResponse).data?.accessToken ?? '';
    };

    [doctorToken, patientToken] = await Promise.all([
      login('bs.nguyenvana@clinic.com', 'doctor123'),
      login('patient.khang@gmail.com', 'patient123'),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /analytics/doctor/me/summary => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/summary')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
    expect((res.body as ApiResponse).success).toBe(true);
  });

  it('GET /analytics/doctor/me/summary?period=week => 200', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/summary?period=week')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/top-diagnoses => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/top-diagnoses')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/booking-status => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/booking-status')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/patients-per-month => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/patients-per-month')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/recent-patients => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/recent-patients')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/today-schedule => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/today-schedule')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/heatmap => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/heatmap')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/clinical-kpis => 200 (doctor)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/clinical-kpis')
      .set('Authorization', `Bearer ${doctorToken}`);
    expect(res.status).toBe(200);
  });

  it('GET /analytics/doctor/me/summary => 403 (patient)', async () => {
    const res = await request(app.getHttpServer())
      .get('/analytics/doctor/me/summary')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(res.status).toBe(403);
  });
});
