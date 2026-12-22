import { ConfigService } from '@nestjs/config';
import { AuditService } from '../src/audit/audit.service';
import { FakeContentSecurityProvider } from '../src/integrations/content-security/fake-content-security.provider';
import { PrismaService } from '../src/prisma/prisma.service';
import { VerificationService } from '../src/verification/verification.service';

function configWithDriver(driver: 'fake' | 'manual'): ConfigService {
  return { get: (key: string) => (key === 'CAMPUS_VERIFIER_DRIVER' ? driver : undefined) } as ConfigService;
}

describe('campus verification providers (fake/manual)', () => {
  let prisma: PrismaService;
  let audit: AuditService;
  let content: FakeContentSecurityProvider;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const openids = [
    `fake:jest-provider-fake-${suffix}`,
    `fake:jest-provider-manual-ok-${suffix}`,
    `fake:jest-provider-manual-no-${suffix}`,
  ];
  const adminUsername = `jest_provider_admin_${suffix}`;
  let adminId = '';

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    audit = new AuditService(prisma);
    content = new FakeContentSecurityProvider();
    const admin = await prisma.adminUser.create({
      data: { username: adminUsername, passwordHash: 'not-used-in-this-test', role: 'SUPER_ADMIN' },
    });
    adminId = admin.id;
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { openid: { in: openids } } });
    const userIds = users.map((user) => user.id);
    if (userIds.length) {
      await prisma.campusVerification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.auditLog.deleteMany({ where: { actorId: adminId } });
    await prisma.adminUser.delete({ where: { id: adminId } });
    await prisma.onModuleDestroy();
  });

  it('fake driver verifies immediately and is idempotent against already verified users', async () => {
    const service = new VerificationService(prisma, configWithDriver('fake'), audit, content);
    const user = await prisma.user.create({
      data: { openid: openids[0], nickname: 'Fake Driver' },
    });
    const result = await service.submit(user.id);
    expect(result).toMatchObject({ status: 'VERIFIED', method: 'FAKE' });
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.campusVerificationStatus).toBe('VERIFIED');
    await expect(service.submit(user.id)).rejects.toMatchObject({ status: 409 });
  });

  it('manual driver requires a statement, creates PENDING, and lets admin approve or reject', async () => {
    const service = new VerificationService(prisma, configWithDriver('manual'), audit, content);
    const okUser = await prisma.user.create({
      data: { openid: openids[1], nickname: 'Manual OK' },
    });
    const noUser = await prisma.user.create({
      data: { openid: openids[2], nickname: 'Manual NO' },
    });

    await expect(service.submit(okUser.id)).rejects.toMatchObject({ status: 422 });
    const submitted = await service.submit(okUser.id, '我是本校 2024 级本科生，申请参与试运行。');
    expect(submitted).toMatchObject({ status: 'PENDING', method: 'MANUAL' });
    await expect(service.submit(okUser.id, '重复提交应当被拒绝。')).rejects.toMatchObject({ status: 409 });

    const pending = await service.getStatus(okUser.id);
    expect(pending).toMatchObject({ status: 'PENDING', driver: 'manual' });
    const approved = await service.approve(submitted.verificationId, adminId, 'req-provider-1');
    expect(approved).toMatchObject({ status: 'VERIFIED', decisionReason: null });
    expect((await service.getStatus(okUser.id)).status).toBe('VERIFIED');

    const noSubmitted = await service.submit(noUser.id, '我是本校在读学生，请审核我的申请。');
    const rejected = await service.reject(noSubmitted.verificationId, adminId, '材料信息不足', 'req-provider-2');
    expect(rejected).toMatchObject({ status: 'REJECTED', decisionReason: '材料信息不足' });
    expect((await service.getStatus(noUser.id)).status).toBe('REJECTED');
    const auditActions = await prisma.auditLog.findMany({ where: { actorId: adminId } });
    expect(auditActions.map((item) => item.action)).toEqual(
      expect.arrayContaining(['VERIFICATION_APPROVED', 'VERIFICATION_REJECTED']),
    );
  });
});

