import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { hashStudentId, maskStudentId } from '../src/auth/student-id.util';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Security regressions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const secret = process.env.ROSTER_HASH_SECRET ?? '';
  const suffix = `${Date.now()}`.slice(-7);
  const password = 'SafePass2026';
  const userIds: string[] = [];
  const rosterHashes: string[] = [];
  const adminIds: string[] = [];

  async function createStudent(tag: string, status: 'ACTIVE' | 'BANNED' = 'ACTIVE') {
    const studentId = `Z${suffix}${tag}`;
    const studentIdHash = hashStudentId(studentId, secret);
    const user = await prisma.user.create({
      data: {
        openid: `unbound:e2e-sec-${suffix}-${tag}`,
        studentIdHash,
        studentIdMasked: maskStudentId(studentId),
        passwordHash: await hash(password),
        nickname: `安全测试${tag}`,
        campusVerificationStatus: 'VERIFIED',
        status,
        verifiedAt: new Date(),
      },
    });
    userIds.push(user.id);
    rosterHashes.push(studentIdHash);
    return { user, studentId };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (adminIds.length > 0) {
      await prisma.adminSession.deleteMany({ where: { adminUserId: { in: adminIds } } });
      await prisma.adminUser.deleteMany({ where: { id: { in: adminIds } } });
    }
    if (userIds.length > 0) {
      await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (rosterHashes.length > 0) {
      await prisma.studentRosterEntry.deleteMany({ where: { studentIdHash: { in: rosterHashes } } });
    }
    await app.close();
  });

  it('locks a student after five concurrent wrong passwords', async () => {
    const { user, studentId } = await createStudent('A');
    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ studentId, password: 'WrongPass2026' }),
      ),
    );
    expect(attempts.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.lockedUntil).not.toBeNull();
    expect(stored.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    const next = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId, password });
    expect(next.status).toBe(429);
    expect(next.body.error.code).toBe('AUTH_ACCOUNT_LOCKED');
  });

  it('locks an admin after five concurrent wrong passwords', async () => {
    const username = `audit-admin-${suffix}`;
    const admin = await prisma.adminUser.create({
      data: { username, passwordHash: await hash(password), role: 'OPERATOR' },
    });
    adminIds.push(admin.id);
    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app.getHttpServer())
          .post('/api/v1/admin/auth/login')
          .set('x-requested-with', 'shuxiang-admin')
          .send({ username, password: 'WrongPass2026' }),
      ),
    );
    expect(attempts.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
    const stored = await prisma.adminUser.findUniqueOrThrow({ where: { id: admin.id } });
    expect(stored.lockedUntil).not.toBeNull();
    expect(stored.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    const next = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .set('x-requested-with', 'shuxiang-admin')
      .send({ username, password });
    expect(next.status).toBe(429);
    expect(next.body.error.code).toBe('ADMIN_LOGIN_LOCKED');
  });

  it('rejects profile and password writes from a banned user session', async () => {
    const { studentId } = await createStudent('B', 'BANNED');
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId, password })
      .expect(200);
    const token = login.body.data.token as string;

    const profile = await request(app.getHttpServer())
      .put('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ nickname: '不应保存' });
    expect(profile.status).toBe(403);
    expect(profile.body.error.code).toBe('ACCOUNT_BANNED');

    const changed = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: password, newPassword: 'NewPass2026', confirmPassword: 'NewPass2026' });
    expect(changed.status).toBe(403);
    expect(changed.body.error.code).toBe('ACCOUNT_BANNED');
  });

  it('does not let change-password bypass the student-ID password rule', async () => {
    const { studentId } = await createStudent('C');
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId, password })
      .expect(200);
    const token = login.body.data.token as string;
    const changed = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: password, newPassword: studentId, confirmPassword: studentId });
    expect(changed.status).toBe(422);
    expect(changed.body.error.code).toBe('PASSWORD_INVALID');
  });

  it('does not leave an old-password session alive after a concurrent login and password change', async () => {
    const { studentId } = await createStudent('D');
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId, password })
      .expect(200);
    const token = login.body.data.token as string;
    const [changed, relogin] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: password,
          newPassword: 'NewPass2026',
          confirmPassword: 'NewPass2026',
        }),
      request(app.getHttpServer()).post('/api/v1/auth/login').send({ studentId, password }),
    ]);
    expect(changed.status).toBe(204);
    if (relogin.status === 200) {
      const tokenAfter = relogin.body.data.token as string;
      const me = await request(app.getHttpServer())
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${tokenAfter}`);
      expect(me.status).toBe(401);
    } else {
      expect(relogin.status).toBe(401);
    }
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId, password: 'NewPass2026' })
      .expect(200);
  });
});
