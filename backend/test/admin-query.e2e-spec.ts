import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

const CSRF = { 'x-requested-with': 'shuxiang-admin' };
const FORBIDDEN_KEYS = new Set([
  'openid',
  'passwordHash',
  'studentIdHash',
  'providerRefHash',
  'failedLoginAttempts',
  'lockedUntil',
  'tokenHash',
  'statement',
  'codeHash',
]);

function collectKeys(value: unknown, keys: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectKeys(item, keys);
    }
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      keys.push(key);
      collectKeys(child, keys);
    }
  }
  return keys;
}

function shanghaiDay(offsetDays = 0): string {
  const shifted = new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 24 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

describe('Admin Phase 2 queries (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  let superAdminId = '';
  let operatorId = '';
  let superCookie = '';
  let operatorCookie = '';
  let studentToken = '';

  let sellerId = '';
  let buyerId = '';
  let thirdId = '';
  let locationId = '';
  const listingIds: string[] = [];
  const reservationIds: string[] = [];
  const caseIds: string[] = [];
  const userIds: string[] = [];
  const inviteCodeIds: string[] = [];
  const adminIds: string[] = [];

  const sellerOpenid = `fake:jest-adminq-seller-${suffix}`;
  const buyerOpenid = `fake:jest-adminq-buyer-${suffix}`;
  const thirdOpenid = `fake:jest-adminq-third-${suffix}`;
  const statementText = `隐私认证说明-${suffix}`;

  const auditMarker = `JESTKW${suffix}`;
  const exportMarker = `JESTEXPORT${suffix}`;
  const bulkAction = `JEST_${suffix}_BULK`;
  const formulaAction = '=SUM(A1:A2)';
  // 导出夹具（formulaAction 与 EXPORT2 两行审计日志）固定落在 2026-12-24（上海日）。
  // 导出查询必须使用同一固定日期，不能跟随系统当天日期，否则跨天后导出区间内没有数据行。
  const exportFixtureDay = '2026-12-24';

  async function createAdmin(username: string, role: 'SUPER_ADMIN' | 'OPERATOR') {
    const raw = `Jest-Admin-${suffix}!A`;
    const passwordHash = await hash(raw);
    const admin = await prisma.adminUser.create({ data: { username, passwordHash, role } });
    adminIds.push(admin.id);
    const login = await request(app.getHttpServer())
      .post('/api/v1/admin/auth/login')
      .set(CSRF)
      .send({ username, password: raw })
      .expect(200);
    const cookies = login.headers['set-cookie'] as unknown as string[];
    return { id: admin.id, cookie: cookies[0].split(';')[0] };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const superAdmin = await createAdmin(`jest-super-${suffix}`, 'SUPER_ADMIN');
    const operator = await createAdmin(`jest-op-${suffix}`, 'OPERATOR');
    superAdminId = superAdmin.id;
    superCookie = superAdmin.cookie;
    operatorId = operator.id;
    operatorCookie = operator.cookie;

    const createdUsers = await Promise.all([
      prisma.user.create({
        data: {
          openid: sellerOpenid,
          nickname: `书巷测试${suffix}卖家`,
          studentIdMasked: '2023****01',
          campusVerificationStatus: 'VERIFIED',
          verifiedAt: new Date('2026-12-20T00:00:00.000Z'),
          status: 'ACTIVE',
          createdAt: new Date('2026-12-20T00:00:00.000Z'),
        },
      }),
      prisma.user.create({
        data: {
          openid: buyerOpenid,
          nickname: `书巷测试${suffix}买家`,
          studentIdMasked: '2024****02',
          campusVerificationStatus: 'REJECTED',
          status: 'BANNED',
          bannedAt: new Date('2026-12-21T00:00:00.000Z'),
          bannedReason: '测试封禁原因',
          createdAt: new Date('2026-12-20T01:00:00.000Z'),
        },
      }),
      prisma.user.create({
        data: {
          openid: thirdOpenid,
          nickname: `其他测试${suffix}用户`,
          studentIdMasked: '2025****03',
          campusVerificationStatus: 'PENDING',
          status: 'ACTIVE',
          createdAt: new Date('2026-12-20T02:00:00.000Z'),
        },
      }),
    ]);
    sellerId = createdUsers[0].id;
    buyerId = createdUsers[1].id;
    thirdId = createdUsers[2].id;
    userIds.push(sellerId, buyerId, thirdId);

    const studentLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: sellerOpenid.replace(/^fake:/, '') })
      .expect(200);
    studentToken = studentLogin.body.data.token;

    const location = await prisma.location.create({
      data: { name: `JEST地点-${suffix}`, enabled: true, sortOrder: 9000 },
    });
    locationId = location.id;

    const imageKey = `/uploads/listings/${sellerId}/11111111-1111-4111-8111-111111111111.jpg`;
    const listingBase = {
      sellerId,
      category: 'TEXTBOOK' as const,
      originalPriceCents: 6800,
      priceCents: 2800,
      conditionLevel: 'LIKE_NEW_90' as const,
      conditionNote: '管理端查询测试用书况说明，页面完整无缺页。',
      coverSource: 'SELLER' as const,
      coverImageKey: imageKey,
      imageKeys: [imageKey],
    };
    const listings = await Promise.all([
      prisma.listing.create({
        data: {
          ...listingBase,
          title: `高数管理端检索${suffix}`,
          titleSearch: `高数管理端检索${suffix}`.toLowerCase(),
          status: 'ON_SALE',
          createdAt: new Date('2026-12-20T15:59:59.000Z'),
          firstPublishedAt: new Date('2026-12-20T15:59:59.000Z'),
        },
      }),
      prisma.listing.create({
        data: {
          ...listingBase,
          title: `线性代数管理端检索${suffix}`,
          titleSearch: `线性代数管理端检索${suffix}`.toLowerCase(),
          status: 'FORCE_DELISTED',
          createdAt: new Date('2026-12-20T16:00:00.000Z'),
          firstPublishedAt: new Date('2026-12-20T16:00:00.000Z'),
        },
      }),
      prisma.listing.create({
        data: {
          ...listingBase,
          title: `英语管理端检索${suffix}`,
          titleSearch: `英语管理端检索${suffix}`.toLowerCase(),
          status: 'REMOVED',
          createdAt: new Date('2026-12-22T08:00:00.000Z'),
          firstPublishedAt: new Date('2026-12-22T08:00:00.000Z'),
        },
      }),
    ]);
    listingIds.push(...listings.map((row) => row.id));

    const reservation = await prisma.reservation.create({
      data: {
        listingId: listings[0].id,
        buyerId,
        sellerId,
        slotStart: new Date('2026-12-25T02:00:00.000Z'),
        slotEnd: new Date('2026-12-25T02:30:00.000Z'),
        locationId,
        locationNameSnapshot: '测试面交地点',
        note: '买方留言备注',
        status: 'CONFIRMED',
        confirmationDeadline: new Date('2026-12-24T14:00:00.000Z'),
        respondedAt: new Date('2026-12-24T09:00:00.000Z'),
        createdAt: new Date('2026-12-24T08:00:00.000Z'),
      },
    });
    reservationIds.push(reservation.id);

    const activeCase = await prisma.enforcementCase.create({
      data: {
        listingId: listings[1].id,
        caseType: 'FORCE_DELIST',
        status: 'ACTIVE',
        reasonCode: 'FALSE_INFO',
        reasonDetail: '测试处置原因说明',
        ruleBasis: '测试规则依据',
        previousListingStatus: 'ON_SALE',
        createdByAdminId: superAdminId,
      },
    });
    const revokedCase = await prisma.enforcementCase.create({
      data: {
        listingId: listings[2].id,
        caseType: 'PERMANENT_REMOVE',
        status: 'REVOKED',
        reasonCode: 'PROHIBITED_BOOK',
        reasonDetail: '测试永久移除原因',
        ruleBasis: '测试规则依据',
        previousListingStatus: 'ON_SALE',
        createdByAdminId: superAdminId,
        revokedAt: new Date('2026-12-23T00:00:00.000Z'),
        revokedByAdminId: superAdminId,
        restorationStatus: 'FORCE_DELISTED',
      },
    });
    caseIds.push(activeCase.id, revokedCase.id);

    await prisma.report.createMany({
      data: [
        {
          targetType: 'LISTING',
          targetId: listings[0].id,
          reporterId: buyerId,
          reasonCode: 'FRAUD',
          detail: '测试未决举报',
          status: 'OPEN',
          scanStatus: 'FLAGGED',
          createdAt: new Date('2026-12-24T06:00:00.000Z'),
        },
        {
          targetType: 'LISTING',
          targetId: listings[1].id,
          reporterId: thirdId,
          reasonCode: 'FALSE_INFO',
          detail: '测试已处理举报',
          status: 'RESOLVED',
          scanStatus: 'PASSED',
          createdAt: new Date('2026-12-23T06:00:00.000Z'),
          handledAt: new Date('2026-12-23T07:00:00.000Z'),
          handledByAdminId: superAdminId,
          resolutionNote: '已处理',
        },
        {
          targetType: 'USER',
          targetId: sellerId,
          reporterId: buyerId,
          reasonCode: 'HARASSMENT',
          detail: '测试针对用户的举报',
          status: 'DISMISSED',
          scanStatus: 'PASSED',
          createdAt: new Date('2026-12-22T06:00:00.000Z'),
          handledAt: new Date('2026-12-22T07:00:00.000Z'),
          handledByAdminId: superAdminId,
          resolutionNote: '不成立',
        },
      ],
    });

    await prisma.appeal.create({
      data: {
        caseId: activeCase.id,
        appellantUserId: sellerId,
        statement: '测试申诉陈述',
        status: 'SUBMITTED',
        createdAt: new Date('2026-12-24T07:00:00.000Z'),
      },
    });

    await prisma.campusVerification.createMany({
      data: [
        {
          userId: thirdId,
          method: 'MANUAL',
          status: 'PENDING',
          statement: statementText,
          submittedAt: new Date('2020-01-01T00:00:01.000Z'),
        },
        {
          userId: thirdId,
          method: 'MANUAL',
          status: 'PENDING',
          statement: '第二条待审认证说明',
          submittedAt: new Date('2020-01-01T00:00:02.000Z'),
        },
        {
          userId: buyerId,
          method: 'INVITE',
          status: 'PENDING',
          statement: '第三条待审认证说明',
          submittedAt: new Date('2020-01-01T00:00:03.000Z'),
        },
      ],
    });

    const inviteCodes = await Promise.all(
      [1, 2, 3].map((index) =>
        prisma.inviteCode.create({
          data: {
            codeHash: `${String(index).padStart(60, '0')}${suffix}`.slice(0, 64),
            batchLabel: `JEST批次-${suffix}-${index}`,
            expiresAt: new Date('2027-01-01T00:00:00.000Z'),
            maxUses: 5,
            createdByAdminId: superAdminId,
            createdAt: new Date(`2026-12-23T0${index}:00:00.000Z`),
          },
        }),
      ),
    );
    inviteCodeIds.push(...inviteCodes.map((row) => row.id));

    await prisma.auditLog.createMany({
      data: [
        {
          actorType: 'SYSTEM',
          action: `JEST_${suffix}_K1`,
          targetType: 'SYSTEM',
          metadata: { marker: auditMarker },
          createdAt: new Date('2026-12-24T01:00:00.000Z'),
        },
        {
          actorType: 'SYSTEM',
          action: `JEST_${suffix}_K2`,
          targetType: 'SYSTEM',
          metadata: { marker: auditMarker },
          createdAt: new Date('2026-12-24T02:00:00.000Z'),
        },
        {
          actorType: 'SYSTEM',
          action: `JEST_${suffix}_K3`,
          targetType: 'SYSTEM',
          metadata: { marker: auditMarker },
          createdAt: new Date('2026-12-24T03:00:00.000Z'),
        },
        {
          actorType: 'ADMIN',
          actorId: superAdminId,
          action: `JEST_${suffix}_BOUNDARY_OLD`,
          targetType: 'SYSTEM',
          createdAt: new Date('2026-12-20T15:59:59.000Z'),
        },
        {
          actorType: 'ADMIN',
          actorId: superAdminId,
          action: `JEST_${suffix}_BOUNDARY_NEW`,
          targetType: 'SYSTEM',
          createdAt: new Date('2026-12-20T16:00:00.000Z'),
        },
        {
          actorType: 'ADMIN',
          actorId: superAdminId,
          action: formulaAction,
          targetType: 'SYSTEM',
          metadata: { marker: exportMarker, note: '含,逗号与"引号"' },
          createdAt: new Date('2026-12-24T04:00:00.000Z'),
        },
        {
          actorType: 'ADMIN',
          actorId: superAdminId,
          action: `JEST_${suffix}_EXPORT2`,
          targetType: 'SYSTEM',
          metadata: { marker: exportMarker },
          createdAt: new Date('2026-12-24T04:30:00.000Z'),
        },
      ],
    });
  });

  afterAll(async () => {
    const adminIdSet = adminIds;
    await prisma.$executeRaw`DELETE FROM audit_logs WHERE action = 'AUDIT_LOG_EXPORTED' AND metadata::text LIKE ${`%${suffix}%`}`;
    await prisma.auditLog.deleteMany({ where: { actorId: { in: adminIdSet } } });
    await prisma.auditLog.deleteMany({ where: { action: { startsWith: `JEST_${suffix}` } } });
    await prisma.$executeRaw`DELETE FROM audit_logs WHERE action = ${formulaAction} AND metadata::text LIKE ${`%${exportMarker}%`}`;
    await prisma.appeal.deleteMany({ where: { appellantUserId: { in: userIds } } });
    await prisma.enforcementCase.deleteMany({ where: { id: { in: caseIds } } });
    await prisma.report.deleteMany({ where: { reporterId: { in: userIds } } });
    await prisma.reservation.deleteMany({ where: { id: { in: reservationIds } } });
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    await prisma.campusVerification.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.idempotencyRecord.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.location.deleteMany({ where: { id: locationId } });
    await prisma.inviteCode.deleteMany({ where: { id: { in: inviteCodeIds } } });
    await prisma.adminSession.deleteMany({ where: { adminUserId: { in: adminIdSet } } });
    await prisma.adminUser.deleteMany({ where: { id: { in: adminIdSet } } });
    await app.close();
  });

  describe('auth and RBAC', () => {
    it('rejects unauthenticated and student bearer callers on new admin routes', async () => {
      for (const path of [
        '/api/v1/admin/overview',
        '/api/v1/admin/listings',
        '/api/v1/admin/users',
        '/api/v1/admin/reservations',
        '/api/v1/admin/audit-logs/export?from=2026-12-24&to=2026-12-24',
      ]) {
        await request(app.getHttpServer()).get(path).expect(401);
        await request(app.getHttpServer())
          .get(path)
          .set('Authorization', `Bearer ${studentToken}`)
          .expect(401);
      }
    });

    it('allows both roles on read endpoints and keeps existing write RBAC unchanged', async () => {
      for (const cookie of [superCookie, operatorCookie]) {
        for (const path of [
          '/api/v1/admin/overview',
          '/api/v1/admin/listings?limit=1',
          '/api/v1/admin/users?limit=1',
          '/api/v1/admin/reservations?limit=1',
          '/api/v1/admin/audit-logs?limit=1',
        ]) {
          const response = await request(app.getHttpServer()).get(path).set('Cookie', cookie);
          expect(response.status).toBe(200);
        }
      }
      const forbiddenInvite = await request(app.getHttpServer())
        .get('/api/v1/admin/invite-codes')
        .set('Cookie', operatorCookie);
      expect(forbiddenInvite.status).toBe(403);
      expect(forbiddenInvite.body.error).toMatchObject({ code: 'FORBIDDEN' });

      const forbiddenRemove = await request(app.getHttpServer())
        .post(`/api/v1/admin/listings/${listingIds[0]}/permanently-remove`)
        .set('Cookie', operatorCookie)
        .set(CSRF)
        .set('Idempotency-Key', '22222222-2222-4222-8222-222222222222')
        .send({
          reasonCode: 'FALSE_INFO',
          reasonDetail: '测试越权',
          ruleBasis: '测试依据',
        });
      expect(forbiddenRemove.status).toBe(403);
    });
  });

  describe('overview', () => {
    it('returns the default 7-day window with zero-filled consecutive trend days', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/admin/overview')
        .set('Cookie', operatorCookie)
        .expect(200);
      const data = response.body.data;
      expect(data.timezone).toBe('Asia/Shanghai');
      expect(data.range.to).toBe(shanghaiDay(0));
      expect(data.range.from).toBe(shanghaiDay(-6));
      expect(data.trend).toHaveLength(7);
      expect(data.trend[0].date).toBe(shanghaiDay(-6));
      expect(data.trend[6].date).toBe(shanghaiDay(0));
      for (const point of data.trend) {
        expect(point).toEqual(
          expect.objectContaining({
            date: expect.any(String),
            newUsers: expect.any(Number),
            newListings: expect.any(Number),
            newReservations: expect.any(Number),
            completedReservations: expect.any(Number),
            newReports: expect.any(Number),
            resolvedReports: expect.any(Number),
            decidedAppeals: expect.any(Number),
          }),
        );
      }
      expect(typeof data.generatedAt).toBe('string');
    });

    it('matches direct database counts for totals, todos and trend definitions', async () => {
      // 用相对今天的 7 天窗口，避免写死起始日导致超过 90 天上限后失败。
      const from = shanghaiDay(-6);
      const to = shanghaiDay(0);
      const response = await request(app.getHttpServer())
        .get(`/api/v1/admin/overview?from=${from}&to=${to}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      const data = response.body.data;

      const start = new Date(`${from}T00:00:00.000+08:00`);
      const end = new Date(`${to}T00:00:00.000+08:00`);
      end.setUTCDate(end.getUTCDate() + 1);
      const inRange = { gte: start, lt: end };

      const [
        usersTotal,
        usersActive,
        usersBanned,
        usersVerified,
        usersPending,
        listingsTotal,
        listingsOnSale,
        listingsForceDelisted,
        listingsRemoved,
        reservationsTotal,
        reportsOpen,
        reportsInReview,
        flaggedPending,
        appealsSubmitted,
        appealsUnderReview,
        activeCases,
        revokedCases,
        pendingVerifications,
        usersNew,
      ] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { status: 'ACTIVE' } }),
        prisma.user.count({ where: { status: 'BANNED' } }),
        prisma.user.count({ where: { campusVerificationStatus: 'VERIFIED' } }),
        prisma.user.count({ where: { campusVerificationStatus: 'PENDING' } }),
        prisma.listing.count(),
        prisma.listing.count({ where: { status: 'ON_SALE' } }),
        prisma.listing.count({ where: { status: 'FORCE_DELISTED' } }),
        prisma.listing.count({ where: { status: 'REMOVED' } }),
        prisma.reservation.count(),
        prisma.report.count({ where: { status: 'OPEN' } }),
        prisma.report.count({ where: { status: 'IN_REVIEW' } }),
        prisma.report.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] }, scanStatus: 'FLAGGED' } }),
        prisma.appeal.count({ where: { status: 'SUBMITTED' } }),
        prisma.appeal.count({ where: { status: 'UNDER_REVIEW' } }),
        prisma.enforcementCase.count({ where: { status: 'ACTIVE', caseType: 'FORCE_DELIST' } }),
        prisma.enforcementCase.count({ where: { status: 'REVOKED' } }),
        prisma.campusVerification.count({ where: { status: 'PENDING' } }),
        prisma.user.count({ where: { createdAt: inRange } }),
      ]);

      expect(data.totals.users).toMatchObject({
        total: usersTotal,
        active: usersActive,
        banned: usersBanned,
        verified: usersVerified,
        pendingVerification: usersPending,
        newInRange: usersNew,
      });
      expect(data.totals.listings).toMatchObject({
        total: listingsTotal,
        onSale: listingsOnSale,
        forceDelisted: listingsForceDelisted,
        removed: listingsRemoved,
      });
      expect(data.totals.reservations.total).toBe(reservationsTotal);
      expect(data.totals.reports).toMatchObject({
        open: reportsOpen,
        inReview: reportsInReview,
        flaggedPending,
      });
      expect(data.totals.appeals).toMatchObject({
        submitted: appealsSubmitted,
        underReview: appealsUnderReview,
      });
      expect(data.totals.enforcementCases).toMatchObject({
        activeForceDelist: activeCases,
        revoked: revokedCases,
      });
      expect(data.todos).toEqual({
        pendingVerifications,
        openReports: reportsOpen + reportsInReview,
        flaggedPendingReports: flaggedPending,
        pendingAppeals: appealsSubmitted + appealsUnderReview,
      });

      const expectedDays = Math.round((end.getTime() - start.getTime()) / 86400000);
      expect(data.trend).toHaveLength(expectedDays);
      const firstDayEnd = new Date(start.getTime() + 86400000);
      const expectedNewUsers = await prisma.user.count({
        where: { createdAt: { gte: start, lt: firstDayEnd } },
      });
      expect(data.trend[0]).toMatchObject({ date: from, newUsers: expectedNewUsers });
    });

    it('validates range bounds and format', async () => {
      const reversed = await request(app.getHttpServer())
        .get('/api/v1/admin/overview?from=2026-12-24&to=2026-12-20')
        .set('Cookie', operatorCookie);
      expect(reversed.status).toBe(400);
      expect(reversed.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

      const badDate = await request(app.getHttpServer())
        .get('/api/v1/admin/overview?from=2026-02-30')
        .set('Cookie', operatorCookie);
      expect(badDate.status).toBe(400);
      expect(badDate.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

      const tooLong = await request(app.getHttpServer())
        .get('/api/v1/admin/overview?from=2026-01-01&to=2026-04-01')
        .set('Cookie', operatorCookie);
      expect(tooLong.status).toBe(422);
      expect(tooLong.body.error).toMatchObject({ code: 'OVERVIEW_RANGE_TOO_LARGE' });

      const ok90 = await request(app.getHttpServer())
        .get('/api/v1/admin/overview?from=2026-09-01&to=2026-11-29')
        .set('Cookie', operatorCookie);
      expect(ok90.status).toBe(200);
      expect(ok90.body.data.trend).toHaveLength(90);
    });
  });

  describe('listings', () => {
    it('filters by seller, keyword, status, category and Shanghai day boundaries', async () => {
      const all = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings?sellerId=${sellerId}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(all.body.meta.total).toBe(3);
      expect(all.body.data.items.map((item: { id: string }) => item.id)).toEqual([
        listingIds[2],
        listingIds[1],
        listingIds[0],
      ]);

      const first = all.body.data.items[2];
      expect(first).toMatchObject({
        id: listingIds[0],
        status: 'ON_SALE',
        coverSource: 'SELLER',
        coverImageUrl: expect.stringMatching(/^\/uploads\/listings\//),
        imageCount: 1,
        openReportCount: 1,
        seller: { id: sellerId, nickname: expect.stringContaining(suffix), status: 'ACTIVE' },
      });
      expect(first.latestActiveCase).toBeNull();
      expect(first.activeReservation).toMatchObject({ status: 'CONFIRMED' });

      const second = all.body.data.items[1];
      expect(second.latestActiveCase).toMatchObject({ caseType: 'FORCE_DELIST' });

      const byKeyword = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings?sellerId=${sellerId}&q=${encodeURIComponent(`高数管理端检索${suffix}`)}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byKeyword.body.meta.total).toBe(1);
      expect(byKeyword.body.data.items[0].id).toBe(listingIds[0]);

      const wildcard = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings?sellerId=${sellerId}&q=${encodeURIComponent('%')}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(wildcard.body.meta.total).toBe(0);

      const byStatus = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings?sellerId=${sellerId}&status=FORCE_DELISTED`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byStatus.body.data.items.map((item: { id: string }) => item.id)).toEqual([listingIds[1]]);

      const byCategory = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings?sellerId=${sellerId}&category=LITERATURE`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byCategory.body.meta.total).toBe(0);

      const boundary = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings?sellerId=${sellerId}&from=2026-12-20&to=2026-12-20`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(boundary.body.meta.total).toBe(1);
      expect(boundary.body.data.items[0].id).toBe(listingIds[0]);

      const nextDay = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings?sellerId=${sellerId}&from=2026-12-21&to=2026-12-21`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(nextDay.body.meta.total).toBe(1);
      expect(nextDay.body.data.items[0].id).toBe(listingIds[1]);
    });

    it('paginates by keyset without duplicates and validates cursor/limit', async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      let total = 0;
      for (let page = 0; page < 5; page += 1) {
        const query = new URLSearchParams({ sellerId, limit: '1' });
        if (cursor) {
          query.set('cursor', cursor);
        }
        const response = await request(app.getHttpServer())
          .get(`/api/v1/admin/listings?${query.toString()}`)
          .set('Cookie', operatorCookie)
          .expect(200);
        total = response.body.meta.total;
        seen.push(...response.body.data.items.map((item: { id: string }) => item.id));
        cursor = response.body.data.nextCursor;
        if (!cursor) break;
      }
      expect(total).toBe(3);
      expect(seen).toEqual([listingIds[2], listingIds[1], listingIds[0]]);

      const badCursor = await request(app.getHttpServer())
        .get('/api/v1/admin/listings?cursor=not-a-cursor')
        .set('Cookie', operatorCookie);
      expect(badCursor.status).toBe(400);
      expect(badCursor.body.error).toMatchObject({ code: 'INVALID_CURSOR' });

      const badLimit = await request(app.getHttpServer())
        .get('/api/v1/admin/listings?limit=51')
        .set('Cookie', operatorCookie);
      expect(badLimit.status).toBe(400);
      expect(badLimit.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('returns bounded detail sections and 404/400 errors', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings/${listingIds[1]}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      const data = response.body.data;
      expect(data).toMatchObject({
        id: listingIds[1],
        conditionNote: expect.stringContaining('管理端查询测试'),
        imageCount: 1,
        openReportCount: 0,
      });
      expect(data.images).toHaveLength(1);
      expect(data.cases).toHaveLength(1);
      expect(data.cases[0]).toMatchObject({ caseType: 'FORCE_DELIST', status: 'ACTIVE' });
      expect(Array.isArray(data.reservations)).toBe(true);
      expect(data.reports).toHaveLength(1);
      expect(data.reports[0]).toMatchObject({ status: 'RESOLVED' });

      const removed = await request(app.getHttpServer())
        .get(`/api/v1/admin/listings/${listingIds[2]}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(removed.body.data.status).toBe('REMOVED');

      const missing = await request(app.getHttpServer())
        .get('/api/v1/admin/listings/33333333-3333-4333-8333-333333333333')
        .set('Cookie', operatorCookie);
      expect(missing.status).toBe(404);
      expect(missing.body.error).toMatchObject({ code: 'LISTING_NOT_FOUND' });

      const invalid = await request(app.getHttpServer())
        .get('/api/v1/admin/listings/not-a-uuid')
        .set('Cookie', operatorCookie);
      expect(invalid.status).toBe(400);
    });
  });

  describe('users', () => {
    it('searches by nickname and masked student id, filters, and paginates', async () => {
      const byNickname = await request(app.getHttpServer())
        .get(`/api/v1/admin/users?q=${encodeURIComponent(`书巷测试${suffix}卖家`)}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byNickname.body.meta.total).toBe(1);
      const item = byNickname.body.data.items[0];
      expect(item).toMatchObject({
        id: sellerId,
        nickname: `书巷测试${suffix}卖家`,
        studentIdMasked: '2023****01',
        status: 'ACTIVE',
        bannedAt: null,
        bannedReason: null,
        campusVerificationStatus: 'VERIFIED',
        counts: { listings: 3, onSaleListings: 1, reportsMade: 0, reportsAgainst: 1, appealsMade: 1 },
      });

      const byMasked = await request(app.getHttpServer())
        .get('/api/v1/admin/users?q=2024****02')
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byMasked.body.data.items.map((row: { id: string }) => row.id)).toContain(buyerId);
      const bannedItem = byMasked.body.data.items.find((row: { id: string }) => row.id === buyerId);
      expect(bannedItem).toMatchObject({
        status: 'BANNED',
        bannedAt: '2026-12-21T00:00:00.000Z',
        bannedReason: '测试封禁原因',
        counts: { listings: 0, reportsMade: 2, reportsAgainst: 0 },
      });

      const byId = await request(app.getHttpServer())
        .get(`/api/v1/admin/users?id=${thirdId}&verification=PENDING&status=ACTIVE`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byId.body.data.items.map((row: { id: string }) => row.id)).toEqual([thirdId]);

      const wildcard = await request(app.getHttpServer())
        .get(`/api/v1/admin/users?q=${encodeURIComponent('%')}&id=${sellerId}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(wildcard.body.meta.total).toBe(0);

      const emptyKeyword = await request(app.getHttpServer())
        .get('/api/v1/admin/users?q=')
        .set('Cookie', operatorCookie);
      expect(emptyKeyword.status).toBe(400);

      const seen: string[] = [];
      let cursor: string | null = null;
      const queryBase = new URLSearchParams({ q: `书巷测试${suffix}`, limit: '1' });
      for (let page = 0; page < 5; page += 1) {
        const query = new URLSearchParams(queryBase);
        if (cursor) query.set('cursor', cursor);
        const response = await request(app.getHttpServer())
          .get(`/api/v1/admin/users?${query.toString()}`)
          .set('Cookie', operatorCookie)
          .expect(200);
        expect(response.body.meta.total).toBe(2);
        seen.push(...response.body.data.items.map((row: { id: string }) => row.id));
        cursor = response.body.data.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toEqual([buyerId, sellerId]);
    });

    it('returns detail without sensitive fields and hides verification statement', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/admin/users/${thirdId}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      const data = response.body.data;
      expect(data).toMatchObject({
        id: thirdId,
        verification: {
          method: 'MANUAL',
          status: 'PENDING',
          submittedAt: '2020-01-01T00:00:02.000Z',
        },
      });
      expect(data.verification).not.toHaveProperty('statement');
      expect(data.counts.listingsByStatus).toMatchObject({
        ON_SALE: 0,
        RESERVATION_PENDING: 0,
        RESERVED: 0,
        SOLD: 0,
        DELISTED: 0,
        FORCE_DELISTED: 0,
        REMOVED: 0,
      });
      expect(typeof data.counts.reservationsAsBuyer).toBe('number');
      expect(Array.isArray(data.enforcementCases)).toBe(true);
      expect(Array.isArray(data.appeals)).toBe(true);

      const keys = collectKeys(response.body);
      for (const key of keys) {
        expect(FORBIDDEN_KEYS.has(key)).toBe(false);
      }
      const serialized = JSON.stringify(response.body);
      expect(serialized).not.toContain(statementText);
      expect(serialized).not.toContain(thirdOpenid);
      expect(serialized).not.toContain('隐私认证说明');

      const sellerDetail = await request(app.getHttpServer())
        .get(`/api/v1/admin/users/${sellerId}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(sellerDetail.body.data.counts).toMatchObject({
        listings: 3,
        onSaleListings: 1,
        reportsAgainst: 1,
        appealsMade: 1,
        activeCases: 1,
        reservationsAsSeller: 1,
        listingsByStatus: { ON_SALE: 1, FORCE_DELISTED: 1, REMOVED: 1 },
      });
      expect(sellerDetail.body.data.enforcementCases).toHaveLength(2);
      expect(sellerDetail.body.data.appeals).toHaveLength(1);
      expect(collectKeys(sellerDetail.body).filter((key) => FORBIDDEN_KEYS.has(key))).toEqual([]);

      const missing = await request(app.getHttpServer())
        .get('/api/v1/admin/users/44444444-4444-4444-8444-444444444444')
        .set('Cookie', operatorCookie);
      expect(missing.status).toBe(404);
      expect(missing.body.error).toMatchObject({ code: 'USER_NOT_FOUND' });
    });
  });

  describe('reservations', () => {
    it('filters, paginates and returns detail fields with masked student ids', async () => {
      const byListing = await request(app.getHttpServer())
        .get(`/api/v1/admin/reservations?listingId=${listingIds[0]}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byListing.body.meta.total).toBe(1);
      const item = byListing.body.data.items[0];
      expect(item).toMatchObject({
        id: reservationIds[0],
        status: 'CONFIRMED',
        locationNameSnapshot: '测试面交地点',
        buyer: { id: buyerId, nickname: expect.stringContaining(suffix), status: 'BANNED' },
        seller: { id: sellerId, status: 'ACTIVE' },
        listing: {
          id: listingIds[0],
          status: 'ON_SALE',
          priceCents: 2800,
          coverSource: 'SELLER',
          coverImageUrl: expect.stringMatching(/^\/uploads\/listings\//),
        },
      });
      expect(item).not.toHaveProperty('note');
      expect(item.buyer).not.toHaveProperty('studentIdMasked');

      const bySlotDate = await request(app.getHttpServer())
        .get('/api/v1/admin/reservations?slotDate=2026-12-25&status=CONFIRMED')
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(bySlotDate.body.data.items.map((row: { id: string }) => row.id)).toContain(
        reservationIds[0],
      );

      const emptySlotDate = await request(app.getHttpServer())
        .get('/api/v1/admin/reservations?slotDate=2026-12-26')
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(emptySlotDate.body.data.items.map((row: { id: string }) => row.id)).not.toContain(
        reservationIds[0],
      );

      const byBuyer = await request(app.getHttpServer())
        .get(`/api/v1/admin/reservations?buyerId=${buyerId}&sellerId=${sellerId}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byBuyer.body.meta.total).toBe(1);

      const badFilter = await request(app.getHttpServer())
        .get('/api/v1/admin/reservations?buyerId=not-a-uuid')
        .set('Cookie', operatorCookie);
      expect(badFilter.status).toBe(400);

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/admin/reservations/${reservationIds[0]}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(detail.body.data).toMatchObject({
        id: reservationIds[0],
        locationId,
        note: '买方留言备注',
        cancelReason: null,
        rejectReason: null,
        buyer: { id: buyerId, studentIdMasked: '2024****02' },
        seller: { id: sellerId, studentIdMasked: '2023****01' },
      });
      expect(collectKeys(detail.body).filter((key) => FORBIDDEN_KEYS.has(key))).toEqual([]);
      expect(JSON.stringify(detail.body)).not.toContain(buyerOpenid);

      const missing = await request(app.getHttpServer())
        .get('/api/v1/admin/reservations/55555555-5555-4555-8555-555555555555')
        .set('Cookie', operatorCookie);
      expect(missing.status).toBe(404);
      expect(missing.body.error).toMatchObject({ code: 'RESERVATION_NOT_FOUND' });
    });
  });

  describe('audit logs extension and export', () => {
    it('filters by keyword in metadata, action, actor and day range with numeric cursor', async () => {
      const byKeyword = await request(app.getHttpServer())
        .get(`/api/v1/admin/audit-logs?actorType=SYSTEM&keyword=${auditMarker}&limit=1`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(byKeyword.body.meta).toEqual({});
      expect(byKeyword.body.data.items).toHaveLength(1);
      const first = byKeyword.body.data.items[0];
      expect(first).toMatchObject({ actorType: 'SYSTEM', action: `JEST_${suffix}_K3` });
      expect(first.metadata).toEqual({ marker: auditMarker });
      expect(byKeyword.body.data.nextCursor).not.toBeNull();

      const second = await request(app.getHttpServer())
        .get(
          `/api/v1/admin/audit-logs?actorType=SYSTEM&keyword=${auditMarker}&limit=1&cursor=${byKeyword.body.data.nextCursor}`,
        )
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(second.body.data.items[0].action).toBe(`JEST_${suffix}_K2`);
      const third = await request(app.getHttpServer())
        .get(
          `/api/v1/admin/audit-logs?actorType=SYSTEM&keyword=${auditMarker}&limit=1&cursor=${second.body.data.nextCursor}`,
        )
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(third.body.data.items[0].action).toBe(`JEST_${suffix}_K1`);
      expect(third.body.data.nextCursor).toBeNull();

      const oldDay = await request(app.getHttpServer())
        .get(
          `/api/v1/admin/audit-logs?actorId=${superAdminId}&action=${encodeURIComponent(`JEST_${suffix}_BOUNDARY_OLD`)}&from=2026-12-20&to=2026-12-20`,
        )
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(oldDay.body.data.items).toHaveLength(1);

      const oldDayMiss = await request(app.getHttpServer())
        .get(
          `/api/v1/admin/audit-logs?actorId=${superAdminId}&action=${encodeURIComponent(`JEST_${suffix}_BOUNDARY_OLD`)}&from=2026-12-21&to=2026-12-21`,
        )
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(oldDayMiss.body.data.items).toHaveLength(0);

      const newDay = await request(app.getHttpServer())
        .get(
          `/api/v1/admin/audit-logs?actorId=${superAdminId}&action=${encodeURIComponent(`JEST_${suffix}_BOUNDARY_NEW`)}&from=2026-12-21&to=2026-12-21`,
        )
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(newDay.body.data.items).toHaveLength(1);

      const badCursor = await request(app.getHttpServer())
        .get('/api/v1/admin/audit-logs?cursor=abc')
        .set('Cookie', operatorCookie);
      expect(badCursor.status).toBe(400);
      expect(badCursor.body.error).toMatchObject({ code: 'INVALID_CURSOR' });
    });

    it('exports CSV with BOM, neutralized formulas, whitelisted columns and an audit trail', async () => {
      const day = exportFixtureDay;
      const missing = await request(app.getHttpServer())
        .get(`/api/v1/admin/audit-logs/export?to=${day}`)
        .set('Cookie', operatorCookie);
      expect(missing.status).toBe(422);
      expect(missing.body.error).toMatchObject({ code: 'EXPORT_RANGE_REQUIRED' });

      const tooLong = await request(app.getHttpServer())
        .get(`/api/v1/admin/audit-logs/export?from=2026-11-01&to=${day}`)
        .set('Cookie', operatorCookie);
      expect(tooLong.status).toBe(422);
      expect(tooLong.body.error).toMatchObject({ code: 'EXPORT_RANGE_TOO_LARGE' });

      const rejectedCursor = await request(app.getHttpServer())
        .get(`/api/v1/admin/audit-logs/export?from=${day}&to=${day}&cursor=1`)
        .set('Cookie', operatorCookie);
      expect(rejectedCursor.status).toBe(400);
      expect(rejectedCursor.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

      const response = await request(app.getHttpServer())
        .get(`/api/v1/admin/audit-logs/export?from=${day}&to=${day}&keyword=${exportMarker}`)
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['content-type']).toContain('charset=utf-8');
      expect(response.headers['content-disposition']).toBe(
        `attachment; filename="audit-logs-${day}_${day}.csv"`,
      );
      expect(response.headers['cache-control']).toBe('no-store');
      const csv = response.text;
      expect(csv.charCodeAt(0)).toBe(0xfeff);
      const lines = csv.slice(1).split('\r\n');
      expect(lines[0]).toBe(
        'id,createdAt,actorType,actorId,action,targetType,targetId,requestId,metadata',
      );
      expect(lines.filter((line) => line.length > 0)).toHaveLength(3);
      const formulaLine = lines.find((line) => line.includes(`'${formulaAction}`));
      expect(formulaLine).toBeDefined();
      expect(formulaLine).toContain(`'${formulaAction}`);
      expect(formulaLine).toContain('""marker""');
      expect(formulaLine).toContain('""note""');
      expect(formulaLine).toContain('含,逗号与');

      const exportAudit = await prisma.auditLog.findFirst({
        where: { action: 'AUDIT_LOG_EXPORTED', actorId: operatorId },
        orderBy: { id: 'desc' },
      });
      expect(exportAudit).not.toBeNull();
      expect(exportAudit?.targetType).toBe('AUDIT_LOG');
      expect(exportAudit?.metadata).toMatchObject({
        from: day,
        to: day,
        filters: { keyword: exportMarker },
        rowCount: 2,
      });
    });

    it('rejects exports over 5000 rows without truncating', async () => {
      await prisma.auditLog.createMany({
        data: Array.from({ length: 5001 }, (_, index) => ({
          actorType: 'SYSTEM',
          action: bulkAction,
          targetType: 'SYSTEM',
          targetId: String(index),
          createdAt: new Date('2026-12-24T05:00:00.000Z'),
        })),
      });
      const day = exportFixtureDay;
      const response = await request(app.getHttpServer())
        .get(`/api/v1/admin/audit-logs/export?from=${day}&to=${day}&action=${bulkAction}`)
        .set('Cookie', operatorCookie);
      expect(response.status).toBe(422);
      expect(response.body.error).toMatchObject({
        code: 'EXPORT_ROW_LIMIT_EXCEEDED',
        details: { limit: 5000 },
      });
      await prisma.auditLog.deleteMany({ where: { action: bulkAction } });
    });
  });

  describe('legacy admin list pagination', () => {
    it('paginates verifications without duplicates and reports total', async () => {
      const totalPending = await prisma.campusVerification.count({ where: { status: 'PENDING' } });
      const limit = Math.min(50, Math.max(1, Math.ceil(totalPending / 2)));
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      let reportedTotal = -1;
      for (let guard = 0; guard < 200; guard += 1) {
        const query = new URLSearchParams({ status: 'PENDING', limit: String(limit) });
        if (cursor) query.set('cursor', cursor);
        const response = await request(app.getHttpServer())
          .get(`/api/v1/admin/verifications?${query.toString()}`)
          .set('Cookie', operatorCookie)
          .expect(200);
        reportedTotal = response.body.meta.total;
        expect(response.body.data.items.length).toBeLessThanOrEqual(limit);
        seen.push(...response.body.data.items.map((row: { id: string }) => row.id));
        pages += 1;
        cursor = response.body.data.nextCursor;
        if (!cursor) break;
      }
      expect(reportedTotal).toBe(totalPending);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toHaveLength(totalPending);
      expect(pages).toBeGreaterThanOrEqual(totalPending > 0 ? 2 : 1);

      const badCursor = await request(app.getHttpServer())
        .get('/api/v1/admin/verifications?cursor=bad')
        .set('Cookie', operatorCookie);
      expect(badCursor.status).toBe(400);
      expect(badCursor.body.error).toMatchObject({ code: 'INVALID_CURSOR' });
    });

    it('paginates invite codes for super admin only', async () => {
      const total = await prisma.inviteCode.count();
      const limit = Math.min(50, Math.max(1, Math.ceil(total / 2)));
      const seen: string[] = [];
      let cursor: string | null = null;
      let reportedTotal = -1;
      for (let guard = 0; guard < 200; guard += 1) {
        const query = new URLSearchParams({ limit: String(limit) });
        if (cursor) query.set('cursor', cursor);
        const response = await request(app.getHttpServer())
          .get(`/api/v1/admin/invite-codes?${query.toString()}`)
          .set('Cookie', superCookie)
          .expect(200);
        reportedTotal = response.body.meta.total;
        seen.push(...response.body.data.items.map((row: { id: string }) => row.id));
        cursor = response.body.data.nextCursor;
        if (!cursor) break;
      }
      expect(reportedTotal).toBe(total);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toHaveLength(total);
      expect(seen).toContain(inviteCodeIds[0]);

      const badCursor = await request(app.getHttpServer())
        .get('/api/v1/admin/invite-codes?cursor=bad')
        .set('Cookie', superCookie);
      expect(badCursor.status).toBe(400);
      expect(badCursor.body.error).toMatchObject({ code: 'INVALID_CURSOR' });
    });

    it('paginates locations for admin while keeping the student endpoint shape', async () => {
      const total = await prisma.location.count();
      const limit = Math.min(50, Math.max(1, Math.ceil(total / 2)));
      const seen: string[] = [];
      let cursor: string | null = null;
      let reportedTotal = -1;
      for (let guard = 0; guard < 200; guard += 1) {
        const query = new URLSearchParams({ limit: String(limit) });
        if (cursor) query.set('cursor', cursor);
        const response = await request(app.getHttpServer())
          .get(`/api/v1/admin/locations?${query.toString()}`)
          .set('Cookie', operatorCookie)
          .expect(200);
        reportedTotal = response.body.meta.total;
        seen.push(...response.body.data.items.map((row: { id: string }) => row.id));
        cursor = response.body.data.nextCursor;
        if (!cursor) break;
      }
      expect(reportedTotal).toBe(total);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toHaveLength(total);
      expect(seen).toContain(locationId);

      const badCursor = await request(app.getHttpServer())
        .get('/api/v1/admin/locations?cursor=bad')
        .set('Cookie', operatorCookie);
      expect(badCursor.status).toBe(400);
      expect(badCursor.body.error).toMatchObject({ code: 'INVALID_CURSOR' });

      const student = await request(app.getHttpServer())
        .get('/api/v1/locations')
        .set('Authorization', `Bearer ${studentToken}`)
        .expect(200);
      expect(Array.isArray(student.body.data.items)).toBe(true);
      expect(student.body.data).not.toHaveProperty('nextCursor');
    });
  });
});
