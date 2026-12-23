import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  RATE_LIMIT_POLICIES,
  rateLimitPoliciesForEnv,
} from '../src/common/rate-limit/rate-limit.types';

describe('M3 login rate-limit client identity behind a trusted proxy (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const firstCode = `jest-proxy-a-${suffix}`;
  const secondCode = `jest-proxy-b-${suffix}`;
  const previousTrustProxy = process.env.TRUST_PROXY_HOPS;

  beforeAll(async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    const policies = {
      ...rateLimitPoliciesForEnv('test'),
      wechatLogin: { limit: 1, windowMs: 60_000 },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_POLICIES)
      .useValue(policies)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (previousTrustProxy === undefined) {
      delete process.env.TRUST_PROXY_HOPS;
    } else {
      process.env.TRUST_PROXY_HOPS = previousTrustProxy;
    }
    const users = await prisma.user.findMany({
      where: { openid: { in: [`fake:${firstCode}`, `fake:${secondCode}`] } },
      select: { id: true },
    });
    const ids = users.map((item) => item.id);
    if (ids.length) {
      await prisma.userSession.deleteMany({ where: { userId: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
    await app.close();
  });

  it('buckets logins by the forwarded client address only when the trusted proxy hop is configured', async () => {
    const login = (forwardedFor: string, code: string) =>
      request(app.getHttpServer())
        .post('/api/v1/auth/wechat-login')
        .set('X-Forwarded-For', forwardedFor)
        .send({ code });

    await login('198.51.100.10', firstCode).expect(200);
    await login('198.51.100.11', secondCode).expect(200);
    const limited = await login('198.51.100.10', firstCode).expect(429);
    expect(limited.body.error).toMatchObject({ code: 'RATE_LIMITED' });
    expect(limited.headers['retry-after']).toEqual(expect.any(String));
  });
});

