import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

const ADMIN_PASSWORD = 'Jest-Admin-Pass-2026!';
const ADMIN_HEADERS = { 'x-requested-with': 'shuxiang-admin' };

function cookiePair(response: request.Response): string {
  const setCookie = response.headers['set-cookie'];
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (!first) {
    throw new Error('Expected a Set-Cookie header');
  }
  return first.split(';')[0];
}

describe('M2 access, verification, admin and listings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const adminUsername = `jest_super_${suffix}`;
  const operatorUsername = `jest_ops_${suffix}`;
  const openids = [
    `fake:jest-m2-seller-${suffix}`,
    `fake:jest-m2-other-${suffix}`,
    `fake:jest-m2-manual-ok-${suffix}`,
    `fake:jest-m2-manual-no-${suffix}`,
  ];
  let superAdminId = '';
  let operatorAdminId = '';
  let superCookie = '';
  let operatorCookie = '';
  let sellerToken = '';
  let sellerId = '';
  let otherToken = '';
  let otherId = '';
  let inviteCode = '';
  let inviteCodeId = '';
  const listingIds: string[] = [];
  const locationIds: string[] = [];
  const locationName = `Jest 预约点 ${suffix}`;
  let originalBooking: Record<string, unknown>;

  async function loginStudent(openid: string): Promise<{ token: string; id: string }> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: openid.replace(/^fake:/, '') })
      .expect(200);
    return { token: response.body.data.token, id: response.body.data.user.id };
  }

  async function cleanup(): Promise<void> {
    const users = await prisma.user.findMany({ where: { openid: { in: openids } } });
    const userIds = users.map((user) => user.id);
    if (userIds.length) {
      await prisma.listing.deleteMany({ where: { sellerId: { in: userIds } } });
      await prisma.inviteRedemption.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.campusVerification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.inviteCode.deleteMany({ where: { batchLabel: `Jest M2 ${suffix}` } });
    if (superAdminId || operatorAdminId) {
      const adminIds = [superAdminId, operatorAdminId].filter(Boolean);
      await prisma.auditLog.deleteMany({ where: { actorId: { in: adminIds } } });
      await prisma.inviteCode.deleteMany({ where: { createdByAdminId: { in: adminIds } } });
      await prisma.adminSession.deleteMany({ where: { adminUserId: { in: adminIds } } });
      await prisma.adminUser.deleteMany({ where: { id: { in: adminIds } } });
    }
    await prisma.location.deleteMany({ where: { name: locationName } });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    await cleanup();

    const passwordHash = await hash(ADMIN_PASSWORD);
    const superAdmin = await prisma.adminUser.create({
      data: { username: adminUsername, passwordHash, role: 'SUPER_ADMIN' },
    });
    const operator = await prisma.adminUser.create({
      data: { username: operatorUsername, passwordHash, role: 'OPERATOR' },
    });
    superAdminId = superAdmin.id;
    operatorAdminId = operator.id;
  });

  afterAll(async () => {
    if (originalBooking) {
      await prisma.systemSetting.updateMany({
        where: { key: 'booking' },
        data: { value: originalBooking as object },
      });
    }
    await cleanup();
    await app.close();
  });

  describe('admin authentication and RBAC', () => {
    it('logs in with Argon2id-verified credentials and sets an opaque HttpOnly session cookie', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/v1/admin/auth/login')
        .send({ username: adminUsername, password: ADMIN_PASSWORD })
        .expect(200);
      const setCookie = response.headers['set-cookie']?.[0] ?? '';
      superCookie = cookiePair(response);

      expect(response.body.data.admin).toMatchObject({
        id: superAdminId,
        username: adminUsername,
        role: 'SUPER_ADMIN',
      });
      expect(JSON.stringify(response.body)).not.toContain('passwordHash');
      expect(setCookie).toContain('shuxiang_admin_session=');
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Strict/i);
      expect(setCookie).toMatch(/Path=\/api\/v1\/admin/i);
      expect(setCookie).toMatch(/Max-Age=7200/i);
      const rawToken = superCookie.split('=')[1];
      const stored = await prisma.adminSession.findUnique({
        where: { tokenHash: (await import('node:crypto')).createHash('sha256').update(rawToken).digest('hex') },
      });
      expect(stored).not.toBeNull();
    });

    it('rejects bad credentials and unauthenticated admin access with structured errors', async () => {
      const bad = await request(app.getHttpServer())
        .post('/api/v1/admin/auth/login')
        .send({ username: adminUsername, password: 'wrong-password' })
        .expect(401);
      expect(bad.body.error).toMatchObject({ code: 'ADMIN_INVALID_CREDENTIALS' });

      const noCookie = await request(app.getHttpServer()).get('/api/v1/admin/auth/me').expect(401);
      expect(noCookie.body.error).toMatchObject({ code: 'ADMIN_AUTH_REQUIRED' });
    });

    it('returns the current admin only with a valid cookie', async () => {
      const me = await request(app.getHttpServer())
        .get('/api/v1/admin/auth/me')
        .set('Cookie', superCookie)
        .expect(200);
      expect(me.body.data).toMatchObject({ username: adminUsername, role: 'SUPER_ADMIN' });
    });
  });

  describe('invite-code verification and student access gate', () => {
    it('allows only SUPER_ADMIN to create invite codes and returns the raw code once', async () => {
      const operatorLogin = await request(app.getHttpServer())
        .post('/api/v1/admin/auth/login')
        .send({ username: operatorUsername, password: ADMIN_PASSWORD })
        .expect(200);
      operatorCookie = cookiePair(operatorLogin);

      const forbidden = await request(app.getHttpServer())
        .post('/api/v1/admin/invite-codes')
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({ batchLabel: `Jest M2 ${suffix}`, maxUses: 5, expiresAt: new Date(Date.now() + 86400000).toISOString() })
        .expect(403);
      expect(forbidden.body.error).toMatchObject({ code: 'FORBIDDEN' });

      const created = await request(app.getHttpServer())
        .post('/api/v1/admin/invite-codes')
        .set('Cookie', superCookie)
        .set(ADMIN_HEADERS)
        .send({ batchLabel: `Jest M2 ${suffix}`, maxUses: 5, expiresAt: new Date(Date.now() + 86400000).toISOString() })
        .expect(201);
      inviteCode = created.body.data.code;
      inviteCodeId = created.body.data.id;
      expect(inviteCode).toMatch(/^SX-[A-F0-9]{12}$/);
      const stored = await prisma.inviteCode.findUnique({ where: { id: inviteCodeId } });
      expect(stored?.codeHash).toMatch(/^[0-9a-f]{64}$/);
      expect(stored?.codeHash).not.toContain(inviteCode);
    });

    it('blocks unverified students from business APIs until they redeem a valid invite code', async () => {
      const seller = await loginStudent(openids[0]);
      sellerToken = seller.token;
      sellerId = seller.id;
      const blocked = await request(app.getHttpServer())
        .get('/api/v1/listings')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(403);
      expect(blocked.body.error).toMatchObject({ code: 'VERIFICATION_REQUIRED' });

      const status = await request(app.getHttpServer())
        .get('/api/v1/verification/status')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      expect(status.body.data).toMatchObject({ status: 'UNVERIFIED', driver: 'invite' });

      const wrongMethod = await request(app.getHttpServer())
        .post('/api/v1/verification/submissions')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({})
        .expect(409);
      expect(wrongMethod.body.error).toMatchObject({ code: 'VERIFICATION_METHOD_NOT_AVAILABLE' });

      const redeemed = await request(app.getHttpServer())
        .post('/api/v1/verification/invite-codes/redeem')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ code: inviteCode })
        .expect(200);
      expect(redeemed.body.data).toMatchObject({ status: 'VERIFIED' });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: sellerId } });
      expect(user.campusVerificationStatus).toBe('VERIFIED');
      expect(user.verifiedAt).not.toBeNull();

      const other = await loginStudent(openids[1]);
      otherToken = other.token;
      otherId = other.id;
      await request(app.getHttpServer())
        .post('/api/v1/verification/invite-codes/redeem')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ code: inviteCode })
        .expect(200);

      const again = await request(app.getHttpServer())
        .post('/api/v1/verification/invite-codes/redeem')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ code: inviteCode })
        .expect(409);
      expect(again.body.error).toMatchObject({ code: 'ALREADY_VERIFIED' });
    });

    it('rejects unknown invite codes without granting verification', async () => {
      const pending = await loginStudent('jest-m2-invalid-code-' + suffix);
      openids.push(`fake:jest-m2-invalid-code-${suffix}`);
      const invalid = await request(app.getHttpServer())
        .post('/api/v1/verification/invite-codes/redeem')
        .set('Authorization', `Bearer ${pending.token}`)
        .send({ code: 'SX-NOT-A-REAL-CODE' })
        .expect(400);
      expect(invalid.body.error).toMatchObject({ code: 'INVITE_CODE_INVALID' });
    });
  });

  describe('manual review decisions (OPERATOR)', () => {
    it('lets an operator approve or reject pending manual verification records', async () => {
      const ok = await loginStudent(openids[2]);
      const no = await loginStudent(openids[3]);
      const okVerification = await prisma.campusVerification.create({
        data: {
          userId: ok.id,
          method: 'MANUAL',
          status: 'PENDING',
          statement: 'Jest 人工审核通过样例',
        },
      });
      const noVerification = await prisma.campusVerification.create({
        data: {
          userId: no.id,
          method: 'MANUAL',
          status: 'PENDING',
          statement: 'Jest 人工审核驳回样例',
        },
      });
      await prisma.user.updateMany({
        where: { id: { in: [ok.id, no.id] } },
        data: { campusVerificationStatus: 'PENDING' },
      });

      const pending = await request(app.getHttpServer())
        .get('/api/v1/admin/verifications?status=PENDING')
        .set('Cookie', operatorCookie)
        .expect(200);
      expect(pending.body.data.items.map((item: { id: string }) => item.id)).toEqual(
        expect.arrayContaining([okVerification.id, noVerification.id]),
      );

      const approved = await request(app.getHttpServer())
        .post(`/api/v1/admin/verifications/${okVerification.id}/approve`)
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({})
        .expect(200);
      expect(approved.body.data).toMatchObject({ status: 'VERIFIED' });
      const okMe = await request(app.getHttpServer())
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${ok.token}`)
        .expect(200);
      expect(okMe.body.data.campusVerificationStatus).toBe('VERIFIED');

      const rejected = await request(app.getHttpServer())
        .post(`/api/v1/admin/verifications/${noVerification.id}/reject`)
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({ reason: '材料无法辨认，请重新提交' })
        .expect(200);
      expect(rejected.body.data).toMatchObject({
        status: 'REJECTED',
        decisionReason: '材料无法辨认，请重新提交',
      });
      const noMe = await request(app.getHttpServer())
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${no.token}`)
        .expect(200);
      expect(noMe.body.data.campusVerificationStatus).toBe('REJECTED');
    });
  });

  describe('listing authoring and public catalog', () => {
    const validNote = '封面有轻微使用痕迹，前两章有少量铅笔标注，无缺页。';
    const basePayload = {
      category: 'TEXTBOOK',
      title: '高等数学（第七版）上册',
      author: '同济大学数学系',
      originalPriceCents: 6800,
      priceCents: 2800,
      conditionLevel: 'LIKE_NEW_90',
      conditionNote: validNote,
    };

    async function createListing(payload: Record<string, unknown>): Promise<Record<string, any>> {
      const response = await request(app.getHttpServer())
        .post('/api/v1/listings')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send(payload)
        .expect(201);
      listingIds.push(response.body.data.id);
      return response.body.data;
    }

    it('validates create payloads and enforces second-hand price <= original price', async () => {
      const tooExpensive = await request(app.getHttpServer())
        .post('/api/v1/listings')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ ...basePayload, priceCents: 7000 })
        .expect(422);
      expect(tooExpensive.body.error).toMatchObject({ code: 'PRICE_EXCEEDS_ORIGINAL' });

      const tooShort = await request(app.getHttpServer())
        .post('/api/v1/listings')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ ...basePayload, conditionNote: '九成新' })
        .expect(400);
      expect(tooShort.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

      const unknownField = await request(app.getHttpServer())
        .post('/api/v1/listings')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ ...basePayload, sellerId: otherId })
        .expect(400);
      expect(unknownField.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('creates listings, lists only ON_SALE by category with cursor pagination, and returns detail', async () => {
      const math = await createListing(basePayload);
      const linear = await createListing({
        ...basePayload,
        title: '线性代数（第六版）',
        author: '同济大学数学系',
        originalPriceCents: 4200,
        priceCents: 1800,
        conditionLevel: 'GOOD_70',
        conditionNote: '有较多课堂笔记和划线，封面边角轻微磨损，正文完整可读。',
      });
      const probability = await createListing({
        ...basePayload,
        title: '概率论与数理统计（第五版）',
        author: '盛骤',
        originalPriceCents: 4900,
        priceCents: 2100,
        conditionLevel: 'GOOD_70',
        conditionNote: '部分章节有公式推导笔记，书角略有磨损，无缺页无水渍。',
      });
      const dictionary = await createListing({
        ...basePayload,
        category: 'REFERENCE',
        title: '牛津高阶英汉双解词典（第10版）',
        author: 'A. S. Hornby',
        originalPriceCents: 16900,
        priceCents: 8800,
        conditionLevel: 'LIKE_NEW_80',
        conditionNote: '书脊完好，内页干净无书写，书口有轻微使用痕迹。',
      });
      const exam = await createListing({
        ...basePayload,
        category: 'EXAM_PREP',
        title: '考研英语历年真题解析',
        author: '张剑',
        originalPriceCents: 8900,
        priceCents: 4200,
        conditionLevel: 'LIKE_NEW_80',
        conditionNote: '前三套有答题痕迹，其余页面干净，无缺页无破损。',
      });

      expect(math).toMatchObject({
        title: '高等数学（第七版）上册',
        status: 'ON_SALE',
        coverPlaceholder: 'cover_textbook',
        priceCents: 2800,
        originalPriceCents: 6800,
        seller: { id: sellerId, nickname: '书巷同学', verified: true, completedDeals: 0 },
      });
      expect(math).not.toHaveProperty('sellerId');
      expect(math).not.toHaveProperty('titleSearch');

      const first = await request(app.getHttpServer())
        .get('/api/v1/listings?category=TEXTBOOK&limit=2')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      expect(first.body.data.items).toHaveLength(2);
      expect(first.body.data.items.every((item: { category: string; status: string }) =>
        item.category === 'TEXTBOOK' && item.status === 'ON_SALE')).toBe(true);
      expect(first.body.data.nextCursor).toEqual(expect.any(String));

      const second = await request(app.getHttpServer())
        .get(`/api/v1/listings?category=TEXTBOOK&limit=2&cursor=${first.body.data.nextCursor}`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      const seen = [...first.body.data.items, ...second.body.data.items].map((item: { id: string }) => item.id);
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen).toEqual(expect.arrayContaining([math.id, linear.id, probability.id]));
      expect(seen).not.toContain(dictionary.id);
      expect(seen).not.toContain(exam.id);

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/listings/${dictionary.id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(detail.body.data).toMatchObject({
        id: dictionary.id,
        category: 'REFERENCE',
        author: 'A. S. Hornby',
        coverPlaceholder: 'cover_reference',
      });
    });

    it('edits only as the seller, then delists, hides from public lists, and relists', async () => {
      const listingId = listingIds[listingIds.length - 1];
      const original = await prisma.listing.findUniqueOrThrow({ where: { id: listingId } });

      const forbiddenEdit = await request(app.getHttpServer())
        .patch(`/api/v1/listings/${listingId}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ priceCents: 3900 })
        .expect(404);
      expect(forbiddenEdit.body.error).toMatchObject({ code: 'LISTING_NOT_FOUND' });

      const updated = await request(app.getHttpServer())
        .patch(`/api/v1/listings/${listingId}`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({ title: '考研英语历年真题解析（2026 修订）', priceCents: 3900 })
        .expect(200);
      expect(updated.body.data).toMatchObject({
        title: '考研英语历年真题解析（2026 修订）',
        priceCents: 3900,
        firstPublishedAt: original.firstPublishedAt.toISOString(),
      });

      const delisted = await request(app.getHttpServer())
        .post(`/api/v1/listings/${listingId}/delist`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({})
        .expect(200);
      expect(delisted.body.data).toMatchObject({ id: listingId, status: 'DELISTED' });

      const publicList = await request(app.getHttpServer())
        .get('/api/v1/listings?category=EXAM_PREP')
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(publicList.body.data.items.map((item: { id: string }) => item.id)).not.toContain(listingId);

      const mine = await request(app.getHttpServer())
        .get('/api/v1/me/listings')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      expect(mine.body.data.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: listingId, status: 'DELISTED' })]),
      );
      expect(
        mine.body.data.items.every((item: { seller: { id: string } }) => item.seller.id === sellerId),
      ).toBe(true);

      const detail = await request(app.getHttpServer())
        .get(`/api/v1/listings/${listingId}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(detail.body.data.status).toBe('DELISTED');

      const invalidRelist = await request(app.getHttpServer())
        .post(`/api/v1/listings/${listingIds[0]}/relist`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({})
        .expect(409);
      expect(invalidRelist.body.error).toMatchObject({ code: 'INVALID_STATE_TRANSITION' });

      const relisted = await request(app.getHttpServer())
        .post(`/api/v1/listings/${listingId}/relist`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({})
        .expect(200);
      expect(relisted.body.data).toMatchObject({
        status: 'ON_SALE',
        firstPublishedAt: original.firstPublishedAt.toISOString(),
      });
    });

    it('keeps banned students read-only and rejects their writes', async () => {
      await prisma.user.update({ where: { id: otherId }, data: { status: 'BANNED' } });
      const read = await request(app.getHttpServer())
        .get('/api/v1/listings')
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);
      expect(read.body.data.items).toBeInstanceOf(Array);

      const write = await request(app.getHttpServer())
        .post('/api/v1/listings')
        .set('Authorization', `Bearer ${otherToken}`)
        .send(basePayload)
        .expect(403);
      expect(write.body.error).toMatchObject({ code: 'ACCOUNT_BANNED' });
      await prisma.user.update({ where: { id: otherId }, data: { status: 'ACTIVE' } });
    });
  });

  describe('locations, booking settings and audit', () => {
    it('manages locations and public/student config with operator permissions and audit trail', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/admin/locations')
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({ name: locationName, enabled: true, sortOrder: 5 })
        .expect(201);
      locationIds.push(created.body.data.id);
      expect(created.body.data).toMatchObject({ name: locationName, enabled: true, sortOrder: 5 });

      await request(app.getHttpServer())
        .patch(`/api/v1/admin/locations/${created.body.data.id}`)
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({ enabled: false, sortOrder: 9 })
        .expect(200);

      const enabledList = await request(app.getHttpServer())
        .get('/api/v1/locations')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      expect(enabledList.body.data.items.map((item: { name: string }) => item.name)).not.toContain(locationName);

      await request(app.getHttpServer())
        .patch(`/api/v1/admin/locations/${created.body.data.id}`)
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({ enabled: true })
        .expect(200);
      const visibleList = await request(app.getHttpServer())
        .get('/api/v1/locations')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      expect(visibleList.body.data.items.map((item: { name: string }) => item.name)).toContain(locationName);
    });

    it('reads and updates booking settings with validation and exposes them to students', async () => {
      const before = await request(app.getHttpServer())
        .get('/api/v1/admin/settings/booking')
        .set('Cookie', operatorCookie)
        .expect(200);
      originalBooking = before.body.data;
      expect(originalBooking).toMatchObject({
        bookingDays: 7,
        slotMinutes: 30,
        dayStart: '08:00',
        dayEnd: '22:00',
        pendingTtlHours: 24,
      });

      const invalid = await request(app.getHttpServer())
        .patch('/api/v1/admin/settings/booking')
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({ slotMinutes: 0 })
        .expect(400);
      expect(invalid.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

      const updated = await request(app.getHttpServer())
        .patch('/api/v1/admin/settings/booking')
        .set('Cookie', operatorCookie)
        .set(ADMIN_HEADERS)
        .send({ slotMinutes: 45, pendingTtlHours: 12 })
        .expect(200);
      expect(updated.body.data).toMatchObject({ slotMinutes: 45, pendingTtlHours: 12 });

      const publicConfig = await request(app.getHttpServer())
        .get('/api/v1/config/booking')
        .set('Authorization', `Bearer ${sellerToken}`)
        .expect(200);
      expect(publicConfig.body.data).toMatchObject({ slotMinutes: 45, pendingTtlHours: 12 });

      const actions = await prisma.auditLog.findMany({
        where: { actorId: { in: [superAdminId, operatorAdminId] } },
        select: { action: true },
      });
      expect(actions.map((item) => item.action)).toEqual(
        expect.arrayContaining([
          'ADMIN_LOGIN',
          'INVITE_CODE_CREATED',
          'VERIFICATION_APPROVED',
          'VERIFICATION_REJECTED',
          'LOCATION_CREATED',
          'LOCATION_UPDATED',
          'BOOKING_SETTINGS_UPDATED',
        ]),
      );
    });
  });
});
