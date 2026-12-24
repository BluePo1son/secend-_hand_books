/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { createAdminApi, type FetchLike } from './api';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const enabled = env?.LIVE_M4B === '1';
const origin = env?.LIVE_M4B_ORIGIN ?? 'http://127.0.0.1:5173';
const adminPassword = env?.LIVE_ADMIN_PASSWORD ?? '';
const operatorPassword = env?.LIVE_OPERATOR_PASSWORD ?? '';
const inviteCode = env?.LIVE_INVITE_CODE ?? 'SHUXIANG-DEMO-2026';

function uuid(): string {
  return crypto.randomUUID();
}
interface StudentResponse { status: number; data: any }
async function studentRequest(token: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<StudentResponse> {
  const response = await fetch(`${origin}/api/v1${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  let parsed: any = text;
  try { parsed = text ? JSON.parse(text) : undefined; } catch { /* keep text */ }
  return { status: response.status, data: parsed };
}
async function loginStudent(label: string): Promise<{ token: string; user: any }> {
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const login = await studentRequest('', 'POST', '/auth/wechat-login', { code: `m4b-proxy-${label}-${suffix}` });
  expect(login.status).toBeLessThan(300);
  const token = login.data.data.token as string;
  const redeemed = await studentRequest(token, 'POST', '/verification/invite-codes/redeem', { code: inviteCode });
  expect(redeemed.status).toBeLessThan(300);
  const me = await studentRequest(token, 'GET', '/me');
  expect(me.status).toBe(200);
  expect(me.data.data.campusVerificationStatus).toBe('VERIFIED');
  return { token, user: me.data.data };
}
function adminSession() {
  let cookie = '';
  const fetchImpl: FetchLike = async (input, init = {}) => {
    const headers = new Headers(init.headers);
    if (cookie) headers.set('Cookie', cookie);
    const response = await fetch(`${origin}${input}`, { ...init, headers });
    const raw = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [response.headers.get('set-cookie') ?? ''];
    const session = raw.find((v) => v.startsWith('shuxiang_admin_session='));
    if (input.endsWith('/auth/login') && response.ok && session) cookie = session.split(';')[0];
    if (input.endsWith('/auth/logout') && response.status === 204) cookie = '';
    return response;
  };
  return createAdminApi({ baseUrl: '', fetchImpl });
}

/**
 * Optional full M4B integration through the actual Vite dev proxy (admin API client + student raw API).
 * Requires LIVE_M4B=1, LIVE_ADMIN_PASSWORD, LIVE_OPERATOR_PASSWORD and a running `pnpm dev` + local M4B API.
 * Creates throwaway verified students/listings/reports/appeals/audit logs. No delete API: listings are
 * best-effort force-delisted in finally even when an assertion fails, so they never stay visible on the storefront.
 */
describe.skipIf(!enabled)('live M4B governance full flow through Vite proxy', () => {
  it('reports -> operator force delist -> permanent remove -> appeal reject -> super restore -> ban/unban -> audit', async () => {
    expect(adminPassword).not.toBe('');
    expect(operatorPassword).not.toBe('');
    const superApi = adminSession();
    const operatorApi = adminSession();
    let reporter: Awaited<ReturnType<typeof loginStudent>> | null = null;
    let seller: Awaited<ReturnType<typeof loginStudent>> | null = null;
    const createdListingIds: string[] = [];
    try {
      await expect(superApi.getMe()).rejects.toMatchObject({ status: 401 });
      await superApi.login('admin', adminPassword);
      await operatorApi.login('operator', operatorPassword);
      reporter = await loginStudent('reporter');
      seller = await loginStudent('seller');
      const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
      const listingBody = (label: string) => ({
        category: 'REFERENCE', title: `M4B联调 ${label} ${suffix}`,
        originalPriceCents: 6600, priceCents: 3300, conditionLevel: 'LIKE_NEW_90',
        conditionNote: 'M4B治理联调测试书：仅用于真实举报、处置、申诉与封禁解封验证。',
      });
      const created = await studentRequest(seller.token, 'POST', '/listings', listingBody('主流程'), { 'Idempotency-Key': uuid() });
      expect(created.status).toBe(201);
      const listingId = created.data.data.id as string;
      createdListingIds.push(listingId);
      const second = await studentRequest(seller.token, 'POST', '/listings', listingBody('运营强制下架'), { 'Idempotency-Key': uuid() });
      expect(second.status).toBe(201);
      const secondId = second.data.data.id as string;
      createdListingIds.push(secondId);

      const maliciousText = '联调举报：疑似诈骗，请勿打开 https://example.invalid/a?x=1&y=<script>alert(1)</script> 保留为纯文本';
      const reportKey = uuid();
      const reportInput = { targetType: 'LISTING', targetId: listingId, reasonCode: 'FRAUD', detail: `  ${maliciousText}  ` };
      const reported = await studentRequest(reporter.token, 'POST', '/reports', reportInput, { 'Idempotency-Key': reportKey });
      expect(reported.status).toBe(201);
      const reportId = reported.data.data.id as string;
      expect(reported.data.data).toMatchObject({ status: 'OPEN', scanStatus: 'PENDING', targetType: 'LISTING', targetId: listingId, detail: maliciousText });
      const replay = await studentRequest(reporter.token, 'POST', '/reports', reportInput, { 'Idempotency-Key': reportKey });
      expect(replay.status).toBe(201);
      expect(replay.data.data.id).toBe(reportId);
      const keyConflict = await studentRequest(reporter.token, 'POST', '/reports', { ...reportInput, detail: '相同幂等键不同内容' }, { 'Idempotency-Key': reportKey });
      expect(keyConflict.status).toBe(409);
      expect(keyConflict.data.error.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      const duplicateOpen = await studentRequest(reporter.token, 'POST', '/reports', { ...reportInput, detail: '另一个键重复举报' }, { 'Idempotency-Key': uuid() });
      expect(duplicateOpen.status).toBe(409);
      expect(duplicateOpen.data.error.code).toBe('REPORT_ALREADY_OPEN');
      const myReports = await studentRequest(reporter.token, 'GET', '/me/reports');
      expect(myReports.data.data.items.some((r: any) => r.id === reportId)).toBe(true);
      const sellerReports = await studentRequest(seller.token, 'GET', '/me/reports');
      expect(sellerReports.data.data.items.some((r: any) => r.id === reportId)).toBe(false);

      const queue = await superApi.listReports({ status: 'OPEN', limit: 20 });
      const found = queue.items.find((r) => r.id === reportId);
      expect(found).toBeDefined();
      expect(found).toMatchObject({ targetType: 'LISTING', reasonCode: 'FRAUD', detail: maliciousText, reporter: { id: reporter.user.id } });
      expect(found?.target.listing).toMatchObject({ id: listingId, title: `M4B联调 主流程 ${suffix}`, sellerId: seller.user.id });
      const flaggedQueue = await superApi.listReports({ scanStatus: 'FLAGGED', limit: 20 });
      expect(Array.isArray(flaggedQueue.items)).toBe(true);
      for (const item of flaggedQueue.items) expect(item.needsPriorityReview).toBe(true);

      const fields = {
        reasonCode: 'FRAUD' as const,
        reasonDetail: 'M4B联调：核实为虚假书目与诈骗引导，决定永久移除。',
        ruleBasis: '校内二手书流转规则：禁止虚假信息、诈骗及校外违规引流。',
        evidenceRefs: ['举报说明文本引用：' + maliciousText.slice(0, 80)],
      };
      const operatorPermanent = await Promise.allSettled([operatorApi.enforceListing(listingId, 'permanently-remove', fields, uuid())]);
      expect(operatorPermanent[0]).toMatchObject({ status: 'rejected', reason: { status: 403, code: 'FORBIDDEN' } });
      const operatorBan = await Promise.allSettled([operatorApi.banUser(seller.user.id, fields)]);
      expect(operatorBan[0]).toMatchObject({ status: 'rejected', reason: { status: 403, code: 'FORBIDDEN' } });
      const operatorUnban = await Promise.allSettled([operatorApi.unbanUser(seller.user.id)]);
      expect(operatorUnban[0]).toMatchObject({ status: 'rejected', reason: { status: 403, code: 'FORBIDDEN' } });

      const forceFields = {
        reasonCode: 'PROHIBITED_BOOK' as const,
        reasonDetail: 'M4B联调：OPERATOR 强制下架整改测试。',
        ruleBasis: '校内二手书流转规则：违规内容需整改复核。',
        evidenceRefs: ['M4B联调运营强制下架文本引用'],
      };
      const operatorForce = await operatorApi.enforceListing(secondId, 'force-delist', forceFields, uuid());
      expect(operatorForce).toMatchObject({ caseType: 'FORCE_DELIST', status: 'ACTIVE', listingId: secondId });
      expect(operatorForce.listing.status).toBe('FORCE_DELISTED');
      const hiddenSecond = await studentRequest(reporter.token, 'GET', `/listings/${secondId}`);
      expect([403, 404]).toContain(hiddenSecond.status);

      const enforceKey = uuid();
      const removed = await superApi.enforceListing(listingId, 'permanently-remove', fields, enforceKey, reportId);
      expect(removed).toMatchObject({ listingId, caseType: 'PERMANENT_REMOVE', status: 'ACTIVE', listing: { status: 'REMOVED' } });
      const replayedEnforcement = await superApi.enforceListing(listingId, 'permanently-remove', fields, enforceKey, reportId);
      expect(replayedEnforcement.id).toBe(removed.id);
      const hiddenMain = await studentRequest(reporter.token, 'GET', `/listings/${listingId}`);
      expect([403, 404]).toContain(hiddenMain.status);
      const resolved = await superApi.resolveReport(reportId, { status: 'RESOLVED', resolutionNote: 'M4B联调：举报成立，已永久移除并留审计。' });
      expect(resolved).toMatchObject({
        id: reportId, status: 'RESOLVED', resolutionNote: 'M4B联调：举报成立，已永久移除并留审计。',
        reporter: { id: reporter.user.id }, handledByAdminId: expect.any(String), target: { type: 'LISTING', id: listingId, listing: { id: listingId, status: 'REMOVED' } }, needsPriorityReview: false,
      });

      const sellerCases = await studentRequest(seller.token, 'GET', '/me/enforcement-cases');
      expect(sellerCases.status).toBe(200);
      expect(sellerCases.data.data.items.some((c: any) => c.id === removed.id && c.status === 'ACTIVE' && c.caseType === 'PERMANENT_REMOVE')).toBe(true);
      const caseDetail = await studentRequest(seller.token, 'GET', `/me/enforcement-cases/${removed.id}`);
      expect(caseDetail.status).toBe(200);
      expect(caseDetail.data.data).toMatchObject({ id: removed.id, reasonDetail: fields.reasonDetail, ruleBasis: fields.ruleBasis, evidenceRefs: fields.evidenceRefs, latestAppeal: null, listing: { status: 'REMOVED', title: `M4B联调 主流程 ${suffix}` } });
      const foreignCase = await studentRequest(reporter.token, 'GET', `/me/enforcement-cases/${removed.id}`);
      expect(foreignCase.status).toBe(404);

      const firstAppeal = await studentRequest(seller.token, 'POST', `/enforcement-cases/${removed.id}/appeals`, { statement: 'M4B联调申诉一：这是正常学习资料，申请人工复核。', evidenceRefs: ['M4B联调文本证据：ISBN 与课程书单'] });
      expect(firstAppeal.status).toBe(201);
      expect(firstAppeal.data.data).toMatchObject({ caseId: removed.id, status: 'SUBMITTED', scanStatus: 'PENDING', evidenceRefs: ['M4B联调文本证据：ISBN 与课程书单'] });
      const firstAppealId = firstAppeal.data.data.id as string;
      const duplicateAppeal = await studentRequest(seller.token, 'POST', `/enforcement-cases/${removed.id}/appeals`, { statement: '重复未决申诉应被拒绝' });
      expect(duplicateAppeal.status).toBe(409);
      expect(duplicateAppeal.data.error.code).toBe('APPEAL_ALREADY_PENDING');
      const stillHidden = await studentRequest(reporter.token, 'GET', `/listings/${listingId}`);
      expect([403, 404]).toContain(stillHidden.status);

      const appeals = await operatorApi.listAppeals({ limit: 20 });
      const pendingAppeal = appeals.items.find((a) => a.id === firstAppealId);
      expect(pendingAppeal).toBeDefined();
      expect(pendingAppeal).toMatchObject({ statement: 'M4B联调申诉一：这是正常学习资料，申请人工复核。', appellant: { id: seller.user.id }, case: { id: removed.id, caseType: 'PERMANENT_REMOVE', reasonDetail: fields.reasonDetail }, listing: { id: listingId } });
      expect(Array.isArray(pendingAppeal?.case.evidenceRefs)).toBe(true);
      const rejected = await operatorApi.decideAppeal(firstAppealId, { decision: 'REJECTED', decisionNote: 'M4B联调：首轮申诉材料不足，驳回并维持永久移除。' });
      expect(rejected).toMatchObject({ id: firstAppealId, status: 'REJECTED', decisionNote: 'M4B联调：首轮申诉材料不足，驳回并维持永久移除。' });
      expect(rejected.resultingStatus).toBeNull();
      const afterReject = await studentRequest(seller.token, 'GET', `/me/enforcement-cases/${removed.id}`);
      expect(afterReject.data.data).toMatchObject({ status: 'ACTIVE', listing: { status: 'REMOVED' }, latestAppeal: { id: firstAppealId, status: 'REJECTED', decisionNote: 'M4B联调：首轮申诉材料不足，驳回并维持永久移除。' } });

      const secondAppeal = await studentRequest(seller.token, 'POST', `/enforcement-cases/${removed.id}/appeals`, { statement: 'M4B联调申诉二：已补充课程书单与正版说明，申请恢复在售。', evidenceRefs: ['M4B联调文本证据二：课程书单与版本页'] });
      expect(secondAppeal.status).toBe(201);
      const secondAppealId = secondAppeal.data.data.id as string;
      const operatorAccept = await Promise.allSettled([operatorApi.decideAppeal(secondAppealId, { decision: 'ACCEPTED', decisionNote: 'OPERATOR 不应能执行接受恢复', restorationStatus: 'ON_SALE' })]);
      expect(operatorAccept[0]).toMatchObject({ status: 'rejected', reason: { status: 403, code: 'FORBIDDEN' } });
      const accepted = await superApi.decideAppeal(secondAppealId, { decision: 'ACCEPTED', decisionNote: 'M4B联调：补充材料属实，误判纠正，恢复在售。', restorationStatus: 'ON_SALE' });
      expect(accepted).toMatchObject({ id: secondAppealId, status: 'ACCEPTED', decisionNote: 'M4B联调：补充材料属实，误判纠正，恢复在售。' });
      expect(accepted.resultingStatus).toBe('ON_SALE');
      const restoredCase = await studentRequest(seller.token, 'GET', `/me/enforcement-cases/${removed.id}`);
      expect(restoredCase.data.data).toMatchObject({ status: 'REVOKED', restorationStatus: 'ON_SALE', listing: { status: 'ON_SALE' }, latestAppeal: { id: secondAppealId, status: 'ACCEPTED', resultingStatus: 'ON_SALE' } });
      expect(restoredCase.data.data.revokedAt).toBeTruthy();
      const restoredPublic = await studentRequest(reporter.token, 'GET', `/listings/${listingId}`);
      expect(restoredPublic.status).toBe(200);
      expect(restoredPublic.data.data.status).toBe('ON_SALE');

      const banFields = {
        reasonCode: 'FRAUD' as const,
        reasonDetail: 'M4B联调：封禁最小流程验证，级联下架在售内容。',
        ruleBasis: '校内二手书流转规则：严重违规账号人工封禁。',
        evidenceRefs: ['M4B联调封禁文本依据'],
      };
      const banned = await superApi.banUser(seller.user.id, banFields);
      expect(banned).toMatchObject({ user: { id: seller.user.id, status: 'BANNED' }, alreadyBanned: false });
      expect(banned.affectedListingIds).toContain(listingId);
      expect(banned.affectedCases.some((c) => c.listingId === listingId && c.caseType === 'FORCE_DELIST')).toBe(true);
      const bannedAgain = await superApi.banUser(seller.user.id, banFields);
      expect(bannedAgain.alreadyBanned).toBe(true);
      const sellerAfterBan = await studentRequest(seller.token, 'GET', '/me');
      expect(sellerAfterBan.data.data.status).toBe('BANNED');
      const bannedRead = await studentRequest(seller.token, 'GET', '/me/enforcement-cases');
      expect(bannedRead.status).toBe(200);
      expect(bannedRead.data.data.items.some((c: any) => c.listingId === listingId && c.caseType === 'FORCE_DELIST' && c.status === 'ACTIVE')).toBe(true);
      const hiddenByBan = await studentRequest(reporter.token, 'GET', `/listings/${listingId}`);
      expect([403, 404]).toContain(hiddenByBan.status);
      const bannedAppealCase = bannedRead.data.data.items.find((c: any) => c.listingId === listingId && c.caseType === 'FORCE_DELIST' && c.status === 'ACTIVE');
      const bannedAppeal = await studentRequest(seller.token, 'POST', `/enforcement-cases/${bannedAppealCase.id}/appeals`, { statement: 'M4B联调封禁后申诉：账号已配合整改，申请人工复核申诉；不请求自动解封。' });
      expect(bannedAppeal.status).toBeLessThan(300);
      const bannedReport = await studentRequest(seller.token, 'POST', '/reports', { targetType: 'LISTING', targetId: secondId, reasonCode: 'OTHER', detail: '封禁用户不应能提交新举报' }, { 'Idempotency-Key': uuid() });
      expect(bannedReport.status).toBe(403);
      expect(bannedReport.data.error.code).toBe('ACCOUNT_BANNED');

      const unbanned = await superApi.unbanUser(seller.user.id);
      expect(unbanned).toMatchObject({ user: { id: seller.user.id, status: 'ACTIVE' }, alreadyActive: false, restoredListingIds: [] });
      const unbannedAgain = await superApi.unbanUser(seller.user.id);
      expect(unbannedAgain.alreadyActive).toBe(true);
      const afterUnbanPublic = await studentRequest(reporter.token, 'GET', `/listings/${listingId}`);
      expect([403, 404]).toContain(afterUnbanPublic.status);
      const afterUnbanCase = await studentRequest(seller.token, 'GET', `/me/enforcement-cases/${bannedAppealCase.id}`);
      expect(afterUnbanCase.data.data).toMatchObject({ status: 'ACTIVE', caseType: 'FORCE_DELIST', listing: { status: 'FORCE_DELISTED' } });

      const logs = await superApi.listAuditLogs({ targetType: 'LISTING', limit: 50 });
      expect(logs.items.some((l) => l.action === 'LISTING_PERMANENTLY_REMOVED' && l.targetId === listingId && l.requestId)).toBe(true);
      expect(logs.items.some((l) => l.action === 'LISTING_FORCE_DELISTED' && l.targetId === secondId)).toBe(true);
      const userLogs = await operatorApi.listAuditLogs({ targetType: 'USER', limit: 50 });
      expect(userLogs.items.some((l) => l.action === 'USER_BANNED' && l.targetId === seller!.user.id)).toBe(true);
      expect(userLogs.items.some((l) => l.action === 'USER_UNBANNED' && l.targetId === seller!.user.id)).toBe(true);
      const reportQueueAgain = await superApi.listReports({ limit: 20 });
      expect(reportQueueAgain.items.find((r) => r.id === reportId)?.status).toBe('RESOLVED');
      await expect(superApi.listAuditLogs({ targetType: 'USER', cursor: 'not-a-cursor' })).rejects.toMatchObject({ status: 400, code: 'INVALID_CURSOR' });
    } finally {
      for (const listingId of createdListingIds) {
        try {
          await superApi.enforceListing(listingId, 'force-delist', {
            reasonCode: 'OTHER',
            reasonDetail: 'M4B联调自动化测试收尾：确保残留书目不对学生端公开展示。',
            ruleBasis: '联调测试数据清理：联调脚本产生的临时书目。',
            evidenceRefs: ['自动化联调收尾清理'],
          }, uuid());
        } catch { /* best-effort: already FORCE_DELISTED/REMOVED or session unavailable */ }
      }
      for (const session of [reporter, seller]) {
        if (session) { try { await studentRequest(session.token, 'POST', '/auth/logout'); } catch { /* best-effort */ } }
      }
      for (const api of [superApi, operatorApi]) {
        try { await api.logout(); } catch { /* best-effort */ }
      }
    }
  }, 40000);
});
