import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { GovernanceScanService } from '../src/governance/governance-scan.service';
import { CONTENT_SECURITY_PROVIDER } from '../src/integrations/content-security/content-security.port';
import { PrismaService } from '../src/prisma/prisma.service';

jest.setTimeout(60_000);
const ADMIN_PASSWORD = 'Jest-M4B-Admin-Pass-2026!';
const ADMIN_HEADERS = { 'x-requested-with': 'shuxiang-admin' };
function cookiePair(response: request.Response): string {
  const raw = response.headers['set-cookie'];
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (!first) throw new Error('missing cookie');
  return first.split(';')[0];
}

describe('M4B governance (real PostgreSQL e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let scan: GovernanceScanService;
  let providerMode: 'ok' | 'fail' | 'flag' = 'ok';
  const provider = { checkText: jest.fn(async () => { if (providerMode === 'fail') throw new Error('injected provider outage'); return providerMode === 'flag' ? { flagged: true } : undefined; }) };
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const userIds: string[] = [];
  const listingIds: string[] = [];
  const adminIds: string[] = [];
  const locationIds: string[] = [];
  let superCookie = '';
  let operatorCookie = '';
  let superId = '';
  let operatorId = '';
  let seller: { id: string; token: string };
  let other: { id: string; token: string };
  let buyer: { id: string; token: string };
  let locationId = '';

  async function student(prefix: string) {
    const code = `m4b-${prefix}-${suffix}`;
    const res = await request(app.getHttpServer()).post('/api/v1/auth/wechat-login').send({ code }).expect(200);
    const id = res.body.data.user.id as string;
    userIds.push(id);
    await prisma.user.update({ where: { id }, data: { campusVerificationStatus: 'VERIFIED', verifiedAt: new Date() } });
    return { id, token: res.body.data.token as string };
  }
  async function createListing(label: string, ownerId = seller.id, status: 'ON_SALE' | 'DELISTED' = 'ON_SALE') {
    const title = `M4B ${label} ${suffix}`;
    const l = await prisma.listing.create({ data: { sellerId: ownerId, category: 'TEXTBOOK', title, titleSearch: title.toLowerCase(), author: 'M4B作者', originalPriceCents: 6800, priceCents: 2800, conditionLevel: 'LIKE_NEW_90', conditionNote: 'M4B 测试用书况说明，页面完整无缺页。', status } });
    listingIds.push(l.id);
    return l;
  }
  async function reservation(listing: { id: string; sellerId: string }, status: 'PENDING_CONFIRMATION' | 'CONFIRMED', overdue = false) {
    const now = new Date();
    const start = overdue ? new Date(now.getTime() - 26 * 3_600_000) : new Date(now.getTime() + 86_400_000);
    const end = overdue ? new Date(now.getTime() - 25 * 3_600_000) : new Date(start.getTime() + 1_800_000);
    const r = await prisma.reservation.create({ data: { listingId: listing.id, buyerId: buyer.id, sellerId: listing.sellerId, slotStart: start, slotEnd: end, locationId, locationNameSnapshot: 'M4B 地点', status, confirmationDeadline: new Date(start.getTime() - 3_600_000), respondedAt: status === 'CONFIRMED' ? now : null } });
    await prisma.listing.update({ where: { id: listing.id }, data: { status: status === 'CONFIRMED' ? 'RESERVED' : 'RESERVATION_PENDING' } });
    return r;
  }
  function adminPost(cookie: string, url: string, body: Record<string, unknown>, key?: string) {
    const r = request(app.getHttpServer()).post(url).set('Cookie', cookie).set(ADMIN_HEADERS);
    if (key) r.set('Idempotency-Key', key);
    return r.send(body);
  }
  const fields = { reasonCode: 'PROHIBITED_BOOK', reasonDetail: '含有违规内容', ruleBasis: '校内二手书发布规范第3条', evidenceRefs: ['截图引用#1'] };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CONTENT_SECURITY_PROVIDER).useValue(provider).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    scan = app.get(GovernanceScanService);
    seller = await student('seller');
    other = await student('other');
    buyer = await student('buyer');
    const location = await prisma.location.create({ data: { name: `M4B 地点 ${suffix}`, enabled: true, sortOrder: 999 } });
    locationId = location.id;
    locationIds.push(location.id);
    const passwordHash = await hash(ADMIN_PASSWORD);
    const superAdmin = await prisma.adminUser.create({ data: { username: `m4b_super_${suffix}`, passwordHash, role: 'SUPER_ADMIN' } });
    const operator = await prisma.adminUser.create({ data: { username: `m4b_ops_${suffix}`, passwordHash, role: 'OPERATOR' } });
    superId = superAdmin.id;
    operatorId = operator.id;
    adminIds.push(superId, operatorId);
    const loginSuper = await request(app.getHttpServer()).post('/api/v1/admin/auth/login').set(ADMIN_HEADERS).send({ username: `m4b_super_${suffix}`, password: ADMIN_PASSWORD }).expect(200);
    superCookie = cookiePair(loginSuper);
    const loginOps = await request(app.getHttpServer()).post('/api/v1/admin/auth/login').set(ADMIN_HEADERS).send({ username: `m4b_ops_${suffix}`, password: ADMIN_PASSWORD }).expect(200);
    operatorCookie = cookiePair(loginOps);
  });

  afterAll(async () => {
    const cases = await prisma.enforcementCase.findMany({ where: { listingId: { in: listingIds } }, select: { id: true } });
    const caseIds = cases.map((c) => c.id);
    const appeals = await prisma.appeal.findMany({ where: { OR: [{ caseId: { in: caseIds } }, { appellantUserId: { in: userIds } }] }, select: { id: true } });
    const appealIds = appeals.map((a) => a.id);
    const reports = await prisma.report.findMany({ where: { reporterId: { in: userIds } }, select: { id: true } });
    const reportIds = reports.map((r) => r.id);
    const reservations = await prisma.reservation.findMany({ where: { listingId: { in: listingIds } }, select: { id: true } });
    const targets = [...listingIds, ...caseIds, ...appealIds, ...reportIds, ...reservations.map((r) => r.id), ...userIds];
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: [...adminIds, ...userIds] } }, { targetId: { in: targets } }] } });
    await prisma.contentScanTask.deleteMany({ where: { OR: [{ targetId: { in: [...reportIds, ...appealIds] } }] } });
    await prisma.idempotencyRecord.deleteMany({ where: { userId: { in: [...adminIds, ...userIds] } } });
    await prisma.appeal.deleteMany({ where: { id: { in: appealIds } } });
    await prisma.enforcementCase.deleteMany({ where: { id: { in: caseIds } } });
    await prisma.report.deleteMany({ where: { id: { in: reportIds } } });
    const conversations = await prisma.conversation.findMany({ where: { listingId: { in: listingIds } }, select: { id: true } });
    const convIds = conversations.map((c) => c.id);
    if (convIds.length) { await prisma.conversationEntry.deleteMany({ where: { conversationId: { in: convIds } } }); await prisma.conversationParticipant.deleteMany({ where: { conversationId: { in: convIds } } }); await prisma.conversation.deleteMany({ where: { id: { in: convIds } } }); }
    await prisma.reservation.deleteMany({ where: { listingId: { in: listingIds } } });
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.location.deleteMany({ where: { id: { in: locationIds } } });
    await prisma.adminSession.deleteMany({ where: { adminUserId: { in: adminIds } } });
    await prisma.adminUser.deleteMany({ where: { id: { in: adminIds } } });
    await app.close();
  });

  it('B1/B2 report MESSAGE is accepted during provider outage, async retries/backoff, preserves original, admin only sees it, resolve validates state', async () => {
    const listing = await createListing('消息举报');
    const conversation = await prisma.conversation.create({ data: { listingId: listing.id, buyerId: buyer.id, sellerId: seller.id } });
    await prisma.conversationParticipant.createMany({ data: [
      { conversationId: conversation.id, userId: buyer.id, role: 'BUYER' },
      { conversationId: conversation.id, userId: seller.id, role: 'SELLER' },
    ] });
    const entry = await prisma.conversationEntry.create({ data: { conversationId: conversation.id, kind: 'TEXT', actorUserId: seller.id, body: '<script>alert(1)</script> https://evil.example 原文', clientMessageId: `m4b-${suffix}` } });
    providerMode = 'fail';
    const key = randomUUID();
    const body = { targetType: 'MESSAGE', targetId: entry.id.toString(), reasonCode: 'HARASSMENT', detail: '原文举报说明 https://example.test' };
    const created = await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).set('Idempotency-Key', key).send(body).expect(201);
    expect(created.body.data).toMatchObject({ targetType: 'MESSAGE', targetId: entry.id.toString(), status: 'OPEN', scanStatus: 'PENDING', detail: body.detail });
    const replay = await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).set('Idempotency-Key', key).send(body).expect(201);
    expect(replay.body).toEqual(created.body);
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).set('Idempotency-Key', key).send({ ...body, detail: '另一个载荷' }).expect(409);
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).set('Idempotency-Key', randomUUID()).send(body).expect(409);
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).send(body).expect(400);
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).set('Idempotency-Key', randomUUID()).send({ ...body, targetId: '999999999' }).expect(404);
    // MESSAGE ids are sequential: a verified outsider must get the same 404 as a missing message.
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${other.token}`).set('Idempotency-Key', randomUUID()).send(body).expect(404);
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).set('Idempotency-Key', randomUUID()).send({ ...body, detail: 'x'.repeat(501) }).expect(422);
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${buyer.token}`).set('Idempotency-Key', randomUUID()).send({ ...body, status: 'RESOLVED' }).expect(400);
    expect(await prisma.contentScanTask.count({ where: { targetType: 'REPORT', targetId: created.body.data.id } })).toBe(1);
    const t0 = new Date();
    const first = await scan.processDueTasks(t0, 100);
    expect(first.failed).toBeGreaterThanOrEqual(1);
    let task = await prisma.contentScanTask.findUniqueOrThrow({ where: { targetType_targetId: { targetType: 'REPORT', targetId: created.body.data.id } } });
    expect(task).toMatchObject({ status: 'PENDING', attempts: 1, lastError: 'CONTENT_SCAN_FAILED' });
    expect(task.nextAttemptAt.getTime() - t0.getTime()).toBe(60_000);
    let report = await prisma.report.findUniqueOrThrow({ where: { id: created.body.data.id } });
    expect(report).toMatchObject({ status: 'OPEN', scanStatus: 'PENDING', detail: body.detail });
    expect((await scan.processDueTasks(new Date(t0.getTime() + 30_000), 100)).processed).toBe(0);
    await scan.processDueTasks(new Date(t0.getTime() + 60_000), 100);
    task = await prisma.contentScanTask.findUniqueOrThrow({ where: { targetType_targetId: { targetType: 'REPORT', targetId: created.body.data.id } } });
    expect(task.attempts).toBe(2);
    expect(task.nextAttemptAt.getTime() - (t0.getTime() + 60_000)).toBe(5 * 60_000);
    providerMode = 'ok';
    const passed = await scan.processDueTasks(new Date(t0.getTime() + 6 * 60_000), 100);
    expect(passed.passed).toBeGreaterThanOrEqual(1);
    report = await prisma.report.findUniqueOrThrow({ where: { id: created.body.data.id } });
    expect(report).toMatchObject({ status: 'OPEN', scanStatus: 'PASSED', detail: body.detail });
    expect((await prisma.conversationEntry.findUniqueOrThrow({ where: { id: entry.id } })).body).toBe(entry.body);
    const mine = await request(app.getHttpServer()).get('/api/v1/me/reports').set('Authorization', `Bearer ${buyer.token}`).expect(200);
    expect(mine.body.data.items.map((i: { id: string }) => i.id)).toContain(report.id);
    const otherMine = await request(app.getHttpServer()).get('/api/v1/me/reports').set('Authorization', `Bearer ${other.token}`).expect(200);
    expect(otherMine.body.data.items.map((i: { id: string }) => i.id)).not.toContain(report.id);
    const adminList = await request(app.getHttpServer()).get('/api/v1/admin/reports?status=OPEN').set('Cookie', operatorCookie).expect(200);
    const adminItem = adminList.body.data.items.find((i: { id: string }) => i.id === report.id);
    expect(adminItem.target.message.body).toBe(entry.body);
    expect(JSON.stringify(adminItem)).not.toContain('openid');
    const forbidden = await adminPost(operatorCookie, `/api/v1/admin/reports/${report.id}/resolve`, { status: 'RESOLVED', resolutionNote: '已核实处理' });
    expect(forbidden.status).toBe(200);
    expect(forbidden.body.data.status).toBe('RESOLVED');
    expect(forbidden.body.data).toMatchObject({
      handledByAdminId: operatorId,
      reporter: { id: buyer.id, nickname: expect.any(String) },
      needsPriorityReview: false,
      target: { type: 'MESSAGE', id: entry.id.toString(), message: { id: entry.id.toString(), body: entry.body } },
    });
    await adminPost(operatorCookie, `/api/v1/admin/reports/${report.id}/resolve`, { status: 'DISMISSED', resolutionNote: '重复处理' }).expect(409);
    const staleEnforcement = await adminPost(superCookie, `/api/v1/admin/listings/${listing.id}/permanently-remove`, { ...fields, reportId: report.id }, randomUUID());
    expect(staleEnforcement.status).toBe(404);
    expect(staleEnforcement.body.error.code).toBe('REPORT_TARGET_NOT_FOUND');
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).toMatchObject({ status: 'ON_SALE' });
    expect(await prisma.enforcementCase.count({ where: { listingId: listing.id } })).toBe(0);
    providerMode = 'flag';
    const flagged = await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${other.token}`).set('Idempotency-Key', randomUUID()).send({ targetType: 'LISTING', targetId: listing.id, reasonCode: 'OTHER', detail: '需优先复核文本' }).expect(201);
    await scan.processDueTasks(new Date(Date.now() + 60_000), 100);
    expect(await prisma.report.findUniqueOrThrow({ where: { id: flagged.body.data.id } })).toMatchObject({ status: 'OPEN', scanStatus: 'FLAGGED' });
    await adminPost(operatorCookie, `/api/v1/admin/reports/${flagged.body.data.id}/resolve`, { status: 'DISMISSED', resolutionNote: '另一运营已判定不成立' }).expect(200);
    const staleListingEnforcement = await adminPost(operatorCookie, `/api/v1/admin/listings/${listing.id}/force-delist`, { ...fields, reportId: flagged.body.data.id }, randomUUID());
    expect(staleListingEnforcement.status).toBe(409);
    expect(staleListingEnforcement.body.error.code).toBe('INVALID_STATE_TRANSITION');
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).toMatchObject({ status: 'ON_SALE' });
    expect(await prisma.enforcementCase.count({ where: { listingId: listing.id } })).toBe(0);
    providerMode = 'ok';
  });

  it('B3 force-delist OPERATOR cancels pending reservation with PLATFORM and stays hidden; idempotency replay/conflict/concurrency', async () => {
    const listing = await createListing('强制下架');
    const reservationRow = await reservation(listing, 'PENDING_CONFIRMATION');
    const key = randomUUID();
    const url = `/api/v1/admin/listings/${listing.id}/force-delist`;
    await adminPost(operatorCookie, url, fields).expect(400);
    await adminPost(operatorCookie, url, { ...fields, reasonDetail: '   ' }, randomUUID()).expect(422);
    await adminPost(operatorCookie, url, { ...fields, evidenceRefs: Array.from({ length: 11 }, (_, i) => `ref-${i}`) }, randomUUID()).expect(422);
    const [a, b] = await Promise.all([adminPost(operatorCookie, url, fields, key), adminPost(operatorCookie, url, fields, key)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body).toEqual(b.body);
    const caseId = a.body.data.id as string;
    expect(a.body.data).toMatchObject({ caseType: 'FORCE_DELIST', status: 'ACTIVE', previousListingStatus: 'RESERVATION_PENDING', cancelledReservationId: reservationRow.id, listing: { status: 'FORCE_DELISTED' } });
    expect(await prisma.enforcementCase.count({ where: { listingId: listing.id } })).toBe(1);
    const res = await prisma.reservation.findUniqueOrThrow({ where: { id: reservationRow.id } });
    expect(res).toMatchObject({ status: 'CANCELLED', cancelledBy: 'PLATFORM', cancelReason: '平台处置' });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('FORCE_DELISTED');
    const replay = await adminPost(operatorCookie, url, fields, key);
    expect(replay.status).toBe(201); expect(replay.body).toEqual(a.body);
    await adminPost(operatorCookie, url, { ...fields, reasonDetail: '不同载荷' }, key).expect(409);
    const again = await adminPost(operatorCookie, url, fields, randomUUID());
    expect(again.status).toBe(409); expect(again.body.error.code).toBe('LISTING_ALREADY_FORCE_DELISTED');
    const publicList = await request(app.getHttpServer()).get('/api/v1/listings?limit=50').set('Authorization', `Bearer ${other.token}`).expect(200);
    expect(publicList.body.data.items.map((i: { id: string }) => i.id)).not.toContain(listing.id);
    await request(app.getHttpServer()).get(`/api/v1/listings/${listing.id}`).set('Authorization', `Bearer ${other.token}`).expect(404);
    const caseRow = await prisma.enforcementCase.findUniqueOrThrow({ where: { id: caseId } });
    expect(Array.isArray(caseRow.evidenceRefs)).toBe(true);
    const reservationAudit = await prisma.auditLog.findFirst({ where: { targetType: 'RESERVATION', targetId: reservationRow.id, action: 'RESERVATION_CANCELLED' } });
    expect(reservationAudit?.metadata).toMatchObject({ cancelledBy: 'PLATFORM', cancelReason: '平台处置', caseId });
  });

  it('B4 permanent remove must be SUPER_ADMIN, cancels overdue CONFIRMED without resale, hidden public, visible seller record/appeal; reject/maintain and accept restoration branches', async () => {
    const listing = await createListing('永久移除');
    const reservationRow = await reservation(listing, 'CONFIRMED', true);
    const url = `/api/v1/admin/listings/${listing.id}/permanently-remove`;
    await adminPost(operatorCookie, url, fields, randomUUID()).expect(403);
    const key = randomUUID();
    const removed = await adminPost(superCookie, url, fields, key).expect(201);
    expect(removed.body.data).toMatchObject({ caseType: 'PERMANENT_REMOVE', status: 'ACTIVE', previousListingStatus: 'RESERVED', cancelledReservationId: reservationRow.id, listing: { status: 'REMOVED' } });
    const caseId = removed.body.data.id as string;
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id: reservationRow.id } })).toMatchObject({ status: 'CANCELLED', cancelledBy: 'PLATFORM', cancelReason: '平台处置' });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('REMOVED');
    await adminPost(superCookie, url, fields, randomUUID()).expect(409);
    await request(app.getHttpServer()).get(`/api/v1/listings/${listing.id}`).set('Authorization', `Bearer ${other.token}`).expect(404);
    const search = await request(app.getHttpServer()).get('/api/v1/search').query({ q: `M4B 永久移除 ${suffix}` }).set('Authorization', `Bearer ${other.token}`).expect(200);
    expect(search.body.data.items).toEqual([]);
    const mineList = await request(app.getHttpServer()).get('/api/v1/me/listings?limit=50').set('Authorization', `Bearer ${seller.token}`).expect(200);
    expect(mineList.body.data.items.find((i: { id: string }) => i.id === listing.id).status).toBe('REMOVED');
    const cases = await request(app.getHttpServer()).get('/api/v1/me/enforcement-cases').set('Authorization', `Bearer ${seller.token}`).expect(200);
    expect(cases.body.data.items.find((i: { id: string }) => i.id === caseId)).toMatchObject({ reasonDetail: fields.reasonDetail, ruleBasis: fields.ruleBasis, status: 'ACTIVE', latestAppeal: null });
    await request(app.getHttpServer()).get(`/api/v1/me/enforcement-cases/${caseId}`).set('Authorization', `Bearer ${other.token}`).expect(404);
    providerMode = 'fail';
    const appeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${caseId}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '这是误判，附原文 https://example.test', evidenceRefs: ['ISBN 引用'] }).expect(201);
    expect(appeal.body.data).toMatchObject({ status: 'SUBMITTED', scanStatus: 'PENDING', caseId });
    const appealId = appeal.body.data.id as string;
    const caseDetailAfterAppeal = await request(app.getHttpServer()).get(`/api/v1/me/enforcement-cases/${caseId}`).set('Authorization', `Bearer ${seller.token}`).expect(200);
    expect(caseDetailAfterAppeal.body.data.latestAppeal).toMatchObject({ id: appealId, case: { id: caseId, listingId: listing.id, caseType: 'PERMANENT_REMOVE' }, listing: { id: listing.id, status: 'REMOVED' } });
    await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${caseId}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '重复未决申诉' }).expect(409);
    await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${caseId}/appeals`).set('Authorization', `Bearer ${other.token}`).send({ statement: '越权申诉' }).expect(404);
    await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${caseId}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '   ' }).expect(422);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('REMOVED');
    providerMode = 'flag';
    await scan.processDueTasks(new Date(Date.now() + 60_000), 100);
    expect(await prisma.appeal.findUniqueOrThrow({ where: { id: appealId } })).toMatchObject({ status: 'SUBMITTED', scanStatus: 'FLAGGED', statement: '这是误判，附原文 https://example.test' });
    const listAppeals = await request(app.getHttpServer()).get('/api/v1/admin/appeals?scanStatus=FLAGGED').set('Cookie', operatorCookie).expect(200);
    expect(listAppeals.body.data.items.find((i: { id: string }) => i.id === appealId)).toMatchObject({ needsPriorityReview: true, statement: appeal.body.data.statement });
    await adminPost(operatorCookie, `/api/v1/admin/appeals/${appealId}/decide`, { decision: 'ACCEPTED', decisionNote: '越权恢复', restorationStatus: 'ON_SALE' }).expect(403);
    const rejected = await adminPost(operatorCookie, `/api/v1/admin/appeals/${appealId}/decide`, { decision: 'REJECTED', decisionNote: '证据不足，维持处置' }).expect(200);
    expect(rejected.body.data).toMatchObject({ status: 'REJECTED', resultingStatus: null, case: { status: 'ACTIVE' } });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('REMOVED');
    const secondAppeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${caseId}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '补充新证据再次申诉' }).expect(201);
    const secondId = secondAppeal.body.data.id as string;
    providerMode = 'flag';
    await adminPost(superCookie, `/api/v1/admin/appeals/${secondId}/decide`, { decision: 'ACCEPTED', decisionNote: '拟恢复', restorationStatus: 'ON_SALE' }).expect(422);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('REMOVED');
    providerMode = 'fail';
    await adminPost(superCookie, `/api/v1/admin/appeals/${secondId}/decide`, { decision: 'ACCEPTED', decisionNote: '拟恢复', restorationStatus: 'ON_SALE' }).expect(503);
    providerMode = 'ok';
    const accepted = await adminPost(superCookie, `/api/v1/admin/appeals/${secondId}/decide`, { decision: 'ACCEPTED', decisionNote: '误判，恢复在售', restorationStatus: 'ON_SALE' }).expect(200);
    expect(accepted.body.data).toMatchObject({ status: 'ACCEPTED', resultingStatus: 'ON_SALE', case: { status: 'REVOKED', restorationStatus: 'ON_SALE' } });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('ON_SALE');
    await request(app.getHttpServer()).get(`/api/v1/listings/${listing.id}`).set('Authorization', `Bearer ${other.token}`).expect(200);
    await adminPost(superCookie, `/api/v1/admin/appeals/${secondId}/decide`, { decision: 'REJECTED', decisionNote: '重复决定' }).expect(409);
    const myAppeals = await request(app.getHttpServer()).get('/api/v1/me/appeals').set('Authorization', `Bearer ${seller.token}`).expect(200);
    expect(myAppeals.body.data.items.map((i: { id: string }) => i.id)).toEqual(expect.arrayContaining([appealId, secondId]));

    const listing2 = await createListing('永久移除整改恢复');
    const removed2 = await adminPost(superCookie, `/api/v1/admin/listings/${listing2.id}/permanently-remove`, fields, randomUUID()).expect(201);
    const app2 = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${removed2.body.data.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '同意整改，申诉改为强制下架' }).expect(201);
    const accepted2 = await adminPost(superCookie, `/api/v1/admin/appeals/${app2.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '需整改，恢复为强制下架', restorationStatus: 'FORCE_DELISTED' }).expect(200);
    expect(accepted2.body.data).toMatchObject({ status: 'ACCEPTED', resultingStatus: 'FORCE_DELISTED', case: { status: 'REVOKED', restorationStatus: 'FORCE_DELISTED' } });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing2.id } })).status).toBe('FORCE_DELISTED');
    await request(app.getHttpServer()).get(`/api/v1/listings/${listing2.id}`).set('Authorization', `Bearer ${other.token}`).expect(404);
    const rectification = await prisma.enforcementCase.findFirstOrThrow({ where: { listingId: listing2.id, status: 'ACTIVE', caseType: 'FORCE_DELIST' } });
    const rectificationAppeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${rectification.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '已完成整改，再次申请恢复在售' }).expect(201);
    const rectified = await adminPost(superCookie, `/api/v1/admin/appeals/${rectificationAppeal.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '整改复核通过，恢复在售', restorationStatus: 'ON_SALE' }).expect(200);
    expect(rectified.body.data).toMatchObject({ status: 'ACCEPTED', resultingStatus: 'ON_SALE', case: { status: 'REVOKED', restorationStatus: 'ON_SALE' } });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing2.id } })).status).toBe('ON_SALE');

    const listing3 = await createListing('旧处置单不能绕过永久移除');
    const oldCase = await adminPost(operatorCookie, `/api/v1/admin/listings/${listing3.id}/force-delist`, fields, randomUUID()).expect(201);
    await adminPost(superCookie, `/api/v1/admin/listings/${listing3.id}/permanently-remove`, fields, randomUUID()).expect(201);
    const oldAppeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${oldCase.body.data.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '仅针对旧强制下架申诉' }).expect(201);
    const blockedRestore = await adminPost(superCookie, `/api/v1/admin/appeals/${oldAppeal.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '旧单恢复应被新永久移除阻止', restorationStatus: 'FORCE_DELISTED' }).expect(409);
    expect(blockedRestore.body.error.code).toBe('LISTING_HAS_OTHER_ACTIVE_ENFORCEMENT');

    const sold = await createListing('已成交不得恢复在售');
    const completedReservation = await reservation(sold, 'CONFIRMED');
    await prisma.reservation.update({ where: { id: completedReservation.id }, data: { status: 'COMPLETED', completedAt: new Date() } });
    await prisma.listing.update({ where: { id: sold.id }, data: { status: 'SOLD' } });
    const removedSold = await adminPost(superCookie, `/api/v1/admin/listings/${sold.id}/permanently-remove`, fields, randomUUID()).expect(201);
    const soldAppeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${removedSold.body.data.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '已售出误判申请复核' }).expect(201);
    const soldOnSale = await adminPost(superCookie, `/api/v1/admin/appeals/${soldAppeal.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '误判但已成交不可恢复在售', restorationStatus: 'ON_SALE' }).expect(422);
    expect(soldOnSale.body.error.code).toBe('SOLD_LISTING_CANNOT_RESTORE_ON_SALE');
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: sold.id } })).toMatchObject({ status: 'REMOVED' });
    expect(await prisma.enforcementCase.findUniqueOrThrow({ where: { id: removedSold.body.data.id } })).toMatchObject({ status: 'ACTIVE' });
    const soldDelisted = await adminPost(superCookie, `/api/v1/admin/appeals/${soldAppeal.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '仅恢复为强制下架，不重新公开', restorationStatus: 'FORCE_DELISTED' }).expect(200);
    expect(soldDelisted.body.data).toMatchObject({ status: 'ACCEPTED', resultingStatus: 'FORCE_DELISTED' });
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: sold.id } })).toMatchObject({ status: 'FORCE_DELISTED' });
    const soldRectification = await prisma.enforcementCase.findFirstOrThrow({ where: { listingId: sold.id, status: 'ACTIVE', caseType: 'FORCE_DELIST' } });
    const soldRectificationAppeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${soldRectification.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '整改后再请复核' }).expect(201);
    const soldAgain = await adminPost(superCookie, `/api/v1/admin/appeals/${soldRectificationAppeal.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '已成交，整改也不能重新公开', restorationStatus: 'ON_SALE' }).expect(422);
    expect(soldAgain.body.error.code).toBe('SOLD_LISTING_CANNOT_RESTORE_ON_SALE');
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: sold.id } })).toMatchObject({ status: 'FORCE_DELISTED' });

    const covered = await createListing('覆盖处置与未决申诉');
    const coveredOldCase = await adminPost(operatorCookie, `/api/v1/admin/listings/${covered.id}/force-delist`, fields, randomUUID()).expect(201);
    const pendingOld = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${coveredOldCase.body.data.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '旧处置单未决申诉' }).expect(201);
    const coveredNewCase = await adminPost(superCookie, `/api/v1/admin/listings/${covered.id}/permanently-remove`, fields, randomUUID()).expect(201);
    const pendingNew = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${coveredNewCase.body.data.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '新永久移除处置单申诉' }).expect(201);
    const blockedByOldAppeal = await adminPost(superCookie, `/api/v1/admin/appeals/${pendingNew.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '先处理旧未决申诉', restorationStatus: 'ON_SALE' }).expect(409);
    expect(blockedByOldAppeal.body.error.code).toBe('OTHER_PENDING_APPEALS_EXIST');
    expect(await prisma.appeal.findUniqueOrThrow({ where: { id: pendingOld.body.data.id } })).toMatchObject({ status: 'SUBMITTED' });
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: covered.id } })).toMatchObject({ status: 'REMOVED' });
    await adminPost(operatorCookie, `/api/v1/admin/appeals/${pendingOld.body.data.id}/decide`, { decision: 'REJECTED', decisionNote: '旧单申诉不成立，维持' }).expect(200);
    const acceptedCovered = await adminPost(superCookie, `/api/v1/admin/appeals/${pendingNew.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '旧单已复核完毕，撤销全部生效处置', restorationStatus: 'ON_SALE' }).expect(200);
    expect(acceptedCovered.body.data).toMatchObject({ status: 'ACCEPTED', resultingStatus: 'ON_SALE', case: { id: coveredNewCase.body.data.id, status: 'REVOKED', restorationStatus: 'ON_SALE' } });
    expect(await prisma.enforcementCase.findMany({ where: { listingId: covered.id }, orderBy: { createdAt: 'asc' } })).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: coveredOldCase.body.data.id, status: 'REVOKED', restorationStatus: 'ON_SALE' }),
      expect.objectContaining({ id: coveredNewCase.body.data.id, status: 'REVOKED', restorationStatus: 'ON_SALE' }),
    ]));
    expect(await prisma.appeal.findUniqueOrThrow({ where: { id: pendingOld.body.data.id } })).toMatchObject({ status: 'REJECTED' });
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: covered.id } })).toMatchObject({ status: 'ON_SALE' });
    expect(blockedRestore.body.error.code).toBe('LISTING_HAS_OTHER_ACTIVE_ENFORCEMENT');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing3.id } })).status).toBe('REMOVED');
    const newCase = await prisma.enforcementCase.findFirstOrThrow({ where: { listingId: listing3.id, status: 'ACTIVE', caseType: 'PERMANENT_REMOVE' } });
    const newAppeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${newCase.id}/appeals`).set('Authorization', `Bearer ${seller.token}`).send({ statement: '针对新的永久移除处置申诉' }).expect(201);
    const blockedOldPending = await adminPost(superCookie, `/api/v1/admin/appeals/${newAppeal.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '旧单未决，不能直接撤销', restorationStatus: 'ON_SALE' });
    expect(blockedOldPending.status).toBe(409);
    expect(blockedOldPending.body.error.code).toBe('OTHER_PENDING_APPEALS_EXIST');
    expect((await prisma.appeal.findUniqueOrThrow({ where: { id: oldAppeal.body.data.id } })).status).toBe('SUBMITTED');
    await adminPost(operatorCookie, `/api/v1/admin/appeals/${oldAppeal.body.data.id}/decide`, { decision: 'REJECTED', decisionNote: '旧处置单申诉不成立，维持' }).expect(200);
    const superseded = await adminPost(superCookie, `/api/v1/admin/appeals/${newAppeal.body.data.id}/decide`, { decision: 'ACCEPTED', decisionNote: '永久移除误判，恢复在售', restorationStatus: 'ON_SALE' }).expect(200);
    expect(superseded.body.data.case.status).toBe('REVOKED');
    expect(await prisma.enforcementCase.count({ where: { listingId: listing3.id, status: 'ACTIVE' } })).toBe(0);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing3.id } })).status).toBe('ON_SALE');
  });

  it('B3 ban/unban is SUPER_ADMIN only, cascades listings/active reservations, banned user stays read-only and can appeal, unban restores nothing', async () => {
    const sellerB = await student('banned-seller');
    const l1 = await createListing('封禁在售', sellerB.id);
    const r1 = await reservation({ ...l1, sellerId: sellerB.id }, 'PENDING_CONFIRMATION');
    const l2 = await createListing('封禁待交易', sellerB.id);
    const r2 = await reservation({ ...l2, sellerId: sellerB.id }, 'CONFIRMED', true);
    await adminPost(operatorCookie, `/api/v1/admin/users/${sellerB.id}/ban`, fields).expect(403);
    const banned = await adminPost(superCookie, `/api/v1/admin/users/${sellerB.id}/ban`, fields).expect(200);
    expect(banned.body.data).toMatchObject({ user: { id: sellerB.id, status: 'BANNED' }, alreadyBanned: false });
    expect(banned.body.data.affectedListingIds.sort()).toEqual([l1.id, l2.id].sort());
    expect(banned.body.data.affectedCases).toHaveLength(2);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: sellerB.id } })).status).toBe('BANNED');
    for (const id of [l1.id, l2.id]) expect((await prisma.listing.findUniqueOrThrow({ where: { id } })).status).toBe('FORCE_DELISTED');
    for (const id of [r1.id, r2.id]) expect(await prisma.reservation.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'CANCELLED', cancelledBy: 'PLATFORM', cancelReason: '平台处置' });
    expect((await adminPost(superCookie, `/api/v1/admin/users/${sellerB.id}/ban`, fields).expect(200)).body.data.alreadyBanned).toBe(true);
    const bannedToken = sellerB.token;
    await request(app.getHttpServer()).get('/api/v1/me/enforcement-cases').set('Authorization', `Bearer ${bannedToken}`).expect(200);
    await request(app.getHttpServer()).post('/api/v1/reports').set('Authorization', `Bearer ${bannedToken}`).set('Idempotency-Key', randomUUID()).send({ targetType: 'LISTING', targetId: l1.id, reasonCode: 'OTHER' }).expect(403);
    const caseId = banned.body.data.affectedCases[0].id as string;
    const appeal = await request(app.getHttpServer()).post(`/api/v1/enforcement-cases/${caseId}/appeals`).set('Authorization', `Bearer ${bannedToken}`).send({ statement: '账号被封仍可提交申诉' }).expect(201);
    expect(appeal.body.data.status).toBe('SUBMITTED');
    await adminPost(operatorCookie, `/api/v1/admin/users/${sellerB.id}/unban`, {}).expect(403);
    const unbanned = await adminPost(superCookie, `/api/v1/admin/users/${sellerB.id}/unban`, {}).expect(200);
    expect(unbanned.body.data).toMatchObject({ user: { status: 'ACTIVE' }, alreadyActive: false, restoredListingIds: [] });
    for (const id of [l1.id, l2.id]) expect((await prisma.listing.findUniqueOrThrow({ where: { id } })).status).toBe('FORCE_DELISTED');
    expect((await adminPost(superCookie, `/api/v1/admin/users/${sellerB.id}/unban`, {}).expect(200)).body.data.alreadyActive).toBe(true);
    await adminPost(superCookie, `/api/v1/admin/users/${sellerB.id}/unban`, { extra: 1 }).expect(400);
    await adminPost(operatorCookie, `/api/v1/admin/listings/${randomUUID()}/permanently-remove`, fields, randomUUID()).expect(403);
  });

  it('audit logs are append-only readable by both admins with cursor pagination and targetType filtering', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/audit-logs').expect(401);
    const first = await request(app.getHttpServer()).get('/api/v1/admin/audit-logs?targetType=REPORT&limit=1').set('Cookie', operatorCookie).expect(200);
    expect(first.body.data.items).toHaveLength(1);
    expect(first.body.data.items[0].targetType).toBe('REPORT');
    expect(first.body.data.nextCursor).toMatch(/^\d+$/);
    const second = await request(app.getHttpServer()).get(`/api/v1/admin/audit-logs?targetType=REPORT&limit=1&cursor=${first.body.data.nextCursor}`).set('Cookie', superCookie).expect(200);
    expect(second.body.data.items).toHaveLength(1);
    expect(BigInt(second.body.data.items[0].id)).toBeLessThan(BigInt(first.body.data.items[0].id));
    await request(app.getHttpServer()).get('/api/v1/admin/audit-logs?cursor=bad').set('Cookie', operatorCookie).expect(400);
    const actions = await prisma.auditLog.findMany({ where: { actorId: { in: adminIds } }, select: { action: true } });
    expect(actions.map((a) => a.action)).toEqual(expect.arrayContaining(['LISTING_FORCE_DELISTED', 'LISTING_PERMANENTLY_REMOVED', 'REPORT_RESOLVED', 'APPEAL_REJECTED', 'APPEAL_ACCEPTED', 'USER_BANNED', 'USER_UNBANNED']));
    await adminPost(operatorCookie, '/api/v1/admin/audit-logs', {}).expect(404);
  });
});
