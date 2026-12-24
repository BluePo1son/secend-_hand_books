import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { hashStudentId, maskStudentId } from '../src/auth/student-id.util';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Student account flow (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const secret = process.env.ROSTER_HASH_SECRET ?? '';
  const suffix = `${Date.now()}`.slice(-6);
  const eligibleId = `T${suffix}01`;
  const ineligibleId = `T${suffix}02`;
  const unregisteredId = `T${suffix}03`;
  const unknownId = `T${suffix}99`;
  const password = 'XueShu2026';
  const hashes: string[] = [];

  const hash = (studentId: string) => hashStudentId(studentId, secret);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    hashes.push(hash(eligibleId), hash(ineligibleId), hash(unregisteredId));
    await prisma.studentRosterEntry.createMany({
      data: [
        { studentIdHash: hash(eligibleId), eligible: true, source: 'test' },
        { studentIdHash: hash(ineligibleId), eligible: false, source: 'test' },
        { studentIdHash: hash(unregisteredId), eligible: true, source: 'test' },
      ],
    });
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { studentIdHash: { in: hashes } },
      select: { id: true },
    });
    const ids = users.map((user) => user.id);
    if (ids.length > 0) {
      await prisma.campusVerification.deleteMany({ where: { userId: { in: ids } } });
      await prisma.userSession.deleteMany({ where: { userId: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.studentRosterEntry.deleteMany({ where: { studentIdHash: { in: hashes } } });
    await app.close();
  });

  it('rejects invalid student IDs and unmatched IDs with distinct errors', async () => {
    const invalid = await request(app.getHttpServer())
      .post('/api/v1/auth/student-verify')
      .send({ studentId: ' 12 ' })
      .expect(400);
    expect(invalid.body.error).toMatchObject({ code: 'STUDENT_ID_INVALID' });

    const unknown = await request(app.getHttpServer())
      .post('/api/v1/auth/student-verify')
      .send({ studentId: unknownId })
      .expect(422);
    expect(unknown.body.error).toMatchObject({
      code: 'STUDENT_ID_NOT_MATCHED',
      message: '该学号暂未匹配到本校在册学生，请核对后重试',
    });

    const ineligible = await request(app.getHttpServer())
      .post('/api/v1/auth/student-verify')
      .send({ studentId: ineligibleId })
      .expect(422);
    expect(ineligible.body.error).toMatchObject({ code: 'STUDENT_ID_NOT_MATCHED' });
  });

  it('normalizes input, verifies against the roster, registers, and auto-logs in', async () => {
    const verify = await request(app.getHttpServer())
      .post('/api/v1/auth/student-verify')
      .send({ studentId: ` ${eligibleId.toLowerCase()} ` })
      .expect(200);
    expect(verify.body.data).toMatchObject({
      verified: true,
      message: '已通过本校学号核验',
    });
    expect(verify.body.data.ticket).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        verificationTicket: verify.body.data.ticket,
        password,
        confirmPassword: password,
        nickname: '测试同学',
        agreeTerms: true,
      })
      .expect(201);
    expect(register.body.data).toMatchObject({
      nextStep: 'home',
      user: {
        nickname: '测试同学',
        avatarKey: 'avatar_default',
        campusVerificationStatus: 'VERIFIED',
        status: 'ACTIVE',
        studentIdMasked: maskStudentId(eligibleId),
      },
    });
    expect(register.body.data.user).not.toHaveProperty('studentIdHash');
    expect(register.body.data.user).not.toHaveProperty('passwordHash');
    expect(register.body.data.user).not.toHaveProperty('studentId');

    const stored = await prisma.user.findUnique({ where: { studentIdHash: hash(eligibleId) } });
    expect(stored?.passwordHash).not.toBe(password);
    expect(stored?.passwordHash).toMatch(/^\$argon2/);
    const verification = await prisma.campusVerification.findFirst({
      where: { userId: stored!.id },
    });
    expect(verification).toMatchObject({ method: 'ROSTER', status: 'VERIFIED' });

    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${register.body.data.token}`)
      .expect(200);
    expect(me.body.data).toMatchObject({
      id: register.body.data.user.id,
      studentIdMasked: maskStudentId(eligibleId),
      completedDeals: 0,
    });

    const duplicate = await request(app.getHttpServer())
      .post('/api/v1/auth/student-verify')
      .send({ studentId: eligibleId })
      .expect(409);
    expect(duplicate.body.error).toMatchObject({
      code: 'STUDENT_ID_REGISTERED',
      message: '该学号已注册，可直接登录或找回密码',
    });
  });

  it('validates password, terms, and ticket before creating an account', async () => {
    const verify = await request(app.getHttpServer())
      .post('/api/v1/auth/student-verify')
      .send({ studentId: unregisteredId })
      .expect(200);
    const ticket = verify.body.data.ticket as string;

    const weak = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ verificationTicket: ticket, password: 'onlyletters', confirmPassword: 'onlyletters', agreeTerms: true })
      .expect(422);
    expect(weak.body.error).toMatchObject({ code: 'PASSWORD_INVALID' });

    const mismatch = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ verificationTicket: ticket, password, confirmPassword: `${password}x`, agreeTerms: true })
      .expect(422);
    expect(mismatch.body.error).toMatchObject({ code: 'PASSWORD_MISMATCH' });

    const noTerms = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ verificationTicket: ticket, password, confirmPassword: password, agreeTerms: false })
      .expect(422);
    expect(noTerms.body.error).toMatchObject({ code: 'TERMS_NOT_AGREED' });

    const tampered = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ verificationTicket: `${ticket}x`, password, confirmPassword: password, agreeTerms: true })
      .expect(400);
    expect(tampered.body.error).toMatchObject({ code: 'VERIFY_TICKET_INVALID' });

    const stillFree = await prisma.user.findUnique({ where: { studentIdHash: hash(unregisteredId) } });
    expect(stillFree).toBeNull();
  });

  it('logs in with student ID + password, hides account existence, and locks after 5 failures', async () => {
    const existing = await prisma.user.findUniqueOrThrow({ where: { studentIdHash: hash(eligibleId) } });
    await prisma.user.update({ where: { id: existing.id }, data: { failedLoginAttempts: 0, lockedUntil: null } });

    const unknown = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId: unknownId, password })
      .expect(401);
    expect(unknown.body.error).toMatchObject({
      code: 'AUTH_INVALID_CREDENTIALS',
      message: '学号或密码不正确',
    });

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const wrong = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ studentId: eligibleId, password: 'WrongPass2026' })
        .expect(401);
      expect(wrong.body.error).toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
    }

    const locked = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId: eligibleId, password })
      .expect(429);
    expect(locked.body.error.code).toBe('AUTH_ACCOUNT_LOCKED');
    expect(locked.body.error.message).toMatch(/^尝试次数过多，请 \d{2}:\d{2} 后再试$/);

    await prisma.user.update({ where: { id: existing.id }, data: { lockedUntil: null, failedLoginAttempts: 0 } });
    const ok = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId: eligibleId.toLowerCase(), password })
      .expect(200);
    expect(ok.body.data).toMatchObject({ nextStep: 'home', user: { id: existing.id } });
  });

  it('updates nickname and preset avatar via PATCH /me and rejects unknown avatars', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ studentId: eligibleId, password })
      .expect(200);
    const token = login.body.data.token as string;

    const updated = await request(app.getHttpServer())
      .put('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ nickname: '新昵称', avatarKey: 'avatar_leaf' })
      .expect(200);
    expect(updated.body.data).toMatchObject({ nickname: '新昵称', avatarKey: 'avatar_leaf' });

    const bad = await request(app.getHttpServer())
      .put('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarKey: 'avatar_upload' })
      .expect(422);
    expect(bad.body.error).toMatchObject({ code: 'AVATAR_INVALID' });

    const shortName = await request(app.getHttpServer())
      .put('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ nickname: '书' })
      .expect(422);
    expect(shortName.body.error).toMatchObject({ code: 'NICKNAME_INVALID' });
  });
});
