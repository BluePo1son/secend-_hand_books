import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import {
  RATE_LIMIT_POLICIES,
  rateLimitPoliciesForEnv,
} from '../src/common/rate-limit/rate-limit.types';
import { PrismaService } from '../src/prisma/prisma.service';

const CSRF = { 'x-requested-with': 'shuxiang-admin' };

function shanghaiDay(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

describe('Admin Phase 2 read rate limits (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  let adminId = '';
  let cookie = '';

  beforeAll(async () => {
    const policies = {
      ...rateLimitPoliciesForEnv('test'),
      adminRead: { limit: 2, windowMs: 60_000 },
      adminAuditExport: { limit: 1, windowMs: 60_000 },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_POLICIES)
      .useValue(policies)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const raw = `Jest-Admin-${suffix}!A`;
    const admin = await prisma.adminUser.create({
      data: {
        username: `jest-rl-${suffix}`,
        passwordHash: await hash(raw),
        role: 'OPERATOR',
      },
    });
    adminId = admin.id;
    const login = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .set(CSRF)
      .send({ username: admin.username, password: raw })
      .expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    cookie = cookies[0].split(';')[0];
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: adminId } });
    await prisma.adminSession.deleteMany({ where: { adminUserId: adminId } });
    await prisma.adminUser.deleteMany({ where: { id: adminId } });
    await app.close();
  });

  it('applies adminRead 429 with Retry-After to new read endpoints', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/overview').set('Cookie', cookie).expect(200);
    await request(app.getHttpServer()).get('/api/v1/admin/listings?limit=1').set('Cookie', cookie).expect(200);
    const limited = await request(app.getHttpServer())
      .get('/api/v1/admin/users?limit=1')
      .set('Cookie', cookie);
    expect(limited.status).toBe(429);
    expect(limited.body.error).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('applies adminAuditExport 429 with Retry-After to audit export', async () => {
    const today = shanghaiDay();
    const first = await request(app.getHttpServer())
      .get(`/api/v1/admin/audit-logs/export?from=${today}&to=${today}`)
      .set('Cookie', cookie);
    expect(first.status).toBe(200);
    const second = await request(app.getHttpServer())
      .get(`/api/v1/admin/audit-logs/export?from=${today}&to=${today}`)
      .set('Cookie', cookie);
    expect(second.status).toBe(429);
    expect(second.body.error).toMatchObject({ code: 'RATE_LIMITED' });
    expect(Number(second.headers['retry-after'])).toBeGreaterThan(0);
  });
});
