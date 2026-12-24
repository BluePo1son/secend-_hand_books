import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import {
  RATE_LIMIT_POLICIES,
  rateLimitPoliciesForEnv,
} from '../src/common/rate-limit/rate-limit.types';

const ADMIN_HEADERS = { 'x-requested-with': 'shuxiang-admin' };

describe('Admin login IP rate limit (e2e)', () => {
  let app: INestApplication;
  const previousTrustProxy = process.env.TRUST_PROXY_HOPS;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  beforeAll(async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    const policies = {
      ...rateLimitPoliciesForEnv('test'),
      adminLogin: { limit: 2, windowMs: 60_000 },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_POLICIES)
      .useValue(policies)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    if (previousTrustProxy === undefined) {
      delete process.env.TRUST_PROXY_HOPS;
    } else {
      process.env.TRUST_PROXY_HOPS = previousTrustProxy;
    }
    await app.close();
  });

  it('returns 429 RATE_LIMITED with Retry-After per real client IP and keeps CSRF protection', async () => {
    const login = (forwardedFor: string, extraHeaders: Record<string, string> = ADMIN_HEADERS) =>
      request(app.getHttpServer())
        .post('/api/v1/admin/auth/login')
        .set('X-Forwarded-For', forwardedFor)
        .set(extraHeaders)
        .send({ username: `missing-admin-${suffix}`, password: 'wrong-password' });

    const noHeader = await login('198.51.100.20', {});
    expect(noHeader.status).toBe(403);
    expect(noHeader.body.error).toMatchObject({ code: 'ADMIN_CSRF_HEADER_REQUIRED' });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const failed = await login('198.51.100.10');
      expect(failed.status).toBe(401);
      expect(failed.body.error).toMatchObject({ code: 'ADMIN_INVALID_CREDENTIALS' });
    }
    const limited = await login('198.51.100.10');
    expect(limited.status).toBe(429);
    expect(limited.body.error).toMatchObject({ code: 'RATE_LIMITED' });
    expect(limited.headers['retry-after']).toEqual(expect.any(String));

    const otherClient = await login('198.51.100.11');
    expect(otherClient.status).toBe(401);
    expect(otherClient.body.error).toMatchObject({ code: 'ADMIN_INVALID_CREDENTIALS' });
  });
});
