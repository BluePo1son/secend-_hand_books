import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { TokenService } from '../src/auth/token.service';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Fake WeChat login skeleton (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const code = `jest-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const openid = `fake:${code}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    const user = await prisma.user.findUnique({ where: { openid } });
    if (user) {
      await prisma.userSession.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('rejects malformed login input with a structured validation error', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: '' })
      .expect(400);

    expect(response.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(typeof response.body.error.requestId).toBe('string');
  });

  it('logs in with a fake code, returns a bearer token, and resolves /me without exposing openid', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code })
      .expect(200);

    expect(login.body.data).toMatchObject({
      nextStep: 'verification',
      user: {
        nickname: '书巷同学',
        avatarKey: 'avatar_default',
        campusVerificationStatus: 'UNVERIFIED',
        status: 'ACTIVE',
      },
    });
    expect(login.body.data.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(login.body.data.user).not.toHaveProperty('openid');

    const stored = await prisma.user.findUnique({ where: { openid } });
    expect(stored).not.toBeNull();
    const sessions = await prisma.userSession.findMany({ where: { userId: stored!.id } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(sessions[0].tokenHash).not.toBe(login.body.data.token);

    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${login.body.data.token}`)
      .expect(200);
    expect(me.body.data).toEqual({ ...login.body.data.user, completedDeals: 0, onSaleCount: 0 });
  });

  it('requires a valid bearer token for /me', async () => {
    const missing = await request(app.getHttpServer()).get('/api/v1/me').expect(401);
    expect(missing.body.error).toMatchObject({ code: 'AUTH_REQUIRED' });

    const invalid = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', 'Bearer not-a-real-session')
      .expect(401);
    expect(invalid.body.error).toMatchObject({ code: 'AUTH_INVALID_SESSION' });
  });

  it('revokes the session on logout', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code })
      .expect(200);
    const token = login.body.data.token as string;

    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    const afterLogout = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(afterLogout.body.error).toMatchObject({ code: 'AUTH_INVALID_SESSION' });
  });

  it('rejects a persisted session after its expiresAt has passed', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code })
      .expect(200);
    const token = login.body.data.token as string;
    const tokens = app.get(TokenService);

    await prisma.userSession.update({
      where: { tokenHash: tokens.hash(token) },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });

    const expired = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
    expect(expired.body.error).toMatchObject({ code: 'AUTH_INVALID_SESSION' });
  });
});
