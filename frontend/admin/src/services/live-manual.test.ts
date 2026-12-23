import { describe, expect, it } from 'vitest';
import { createAdminApi, type FetchLike } from './api';

const env = (
  globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
).process?.env;
const enabled = env?.LIVE_MANUAL === '1';
const origin = env?.LIVE_MANUAL_ORIGIN ?? 'http://127.0.0.1:5173';
const adminPassword = env?.LIVE_ADMIN_PASSWORD ?? '';

interface StudentSession {
  token: string;
  user: { id: string; nickname: string; campusVerificationStatus: string; status: string };
}

/**
 * Optional acceptance test for a temporary backend started with CAMPUS_VERIFIER_DRIVER=manual.
 * It drives the admin API client through the real Vite proxy and creates two throwaway students.
 */
describe.skipIf(!enabled)('live manual-driver verification approval and rejection', () => {
  it('approves one pending text verification and rejects another with a visible reason', async () => {
    expect(adminPassword).not.toBe('');
    let cookie = '';
    const fetchImpl: FetchLike = async (input, init = {}) => {
      const headers = new Headers(init.headers);
      if (cookie) {
        headers.set('Cookie', cookie);
      }
      const response = await fetch(`${origin}${input}`, { ...init, headers });
      const cookies = (
        response.headers as Headers & { getSetCookie?: () => string[] }
      ).getSetCookie?.() ?? [response.headers.get('set-cookie') ?? ''];
      const sessionCookie = cookies.find((value) =>
        value.startsWith('shuxiang_admin_session='),
      );
      if (input.endsWith('/auth/login') && response.ok && sessionCookie) {
        cookie = sessionCookie.split(';')[0];
      }
      if (input.endsWith('/auth/logout') && response.status === 204) {
        cookie = '';
      }
      return response;
    };

    async function createPendingStudent(label: string): Promise<{
      session: StudentSession;
      verificationId: string;
    }> {
      const code = `manual-${label}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const loginResponse = await fetch(`${origin}/api/v1/auth/wechat-login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      expect(loginResponse.status).toBe(200);
      const loginPayload = (await loginResponse.json()) as { data: StudentSession };
      expect(loginPayload.data.user.campusVerificationStatus).toBe('UNVERIFIED');
      const authHeaders = {
        'content-type': 'application/json',
        Authorization: `Bearer ${loginPayload.data.token}`,
      };
      const submitResponse = await fetch(`${origin}/api/v1/verification/submissions`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ statement: `书巷前端验收临时申请（${label}）：本校在读学生，仅用于本地联调。` }),
      });
      expect(submitResponse.status).toBe(200);
      const submitPayload = (await submitResponse.json()) as {
        data: { status: string; verificationId: string };
      };
      expect(submitPayload.data.status).toBe('PENDING');
      return { session: loginPayload.data, verificationId: submitPayload.data.verificationId };
    }

    const api = createAdminApi({ baseUrl: '', fetchImpl });
    let approvedToken = '';
    let rejectedToken = '';
    try {
      const admin = await api.login('admin', adminPassword);
      expect(admin.admin.role).toBe('SUPER_ADMIN');

      const approveCandidate = await createPendingStudent('approve');
      approvedToken = approveCandidate.session.token;
      const pendingBeforeApprove = await api.listVerifications('PENDING');
      expect(
        pendingBeforeApprove.items.some((item) => item.id === approveCandidate.verificationId),
      ).toBe(true);
      const approved = await api.approveVerification(approveCandidate.verificationId);
      expect(approved).toMatchObject({
        id: approveCandidate.verificationId,
        status: 'VERIFIED',
        decisionReason: null,
      });
      const meAfterApprove = (await (
        await fetch(`${origin}/api/v1/me`, {
          headers: { Authorization: `Bearer ${approvedToken}` },
        })
      ).json()) as { data: { campusVerificationStatus: string } };
      expect(meAfterApprove.data.campusVerificationStatus).toBe('VERIFIED');

      const rejectCandidate = await createPendingStudent('reject');
      rejectedToken = rejectCandidate.session.token;
      const reason = ' 联调驳回：请补充可核验的校内身份说明 ';
      const rejected = await api.rejectVerification(rejectCandidate.verificationId, reason.trim());
      expect(rejected).toMatchObject({
        id: rejectCandidate.verificationId,
        status: 'REJECTED',
        decisionReason: reason.trim(),
      });
      const statusAfterReject = (await (
        await fetch(`${origin}/api/v1/verification/status`, {
          headers: { Authorization: `Bearer ${rejectedToken}` },
        })
      ).json()) as {
        data: { status: string; latest: { status: string; decisionReason: string | null } };
      };
      expect(statusAfterReject.data.status).toBe('REJECTED');
      expect(statusAfterReject.data.latest).toMatchObject({
        status: 'REJECTED',
        decisionReason: reason.trim(),
      });

      const pendingAfter = await api.listVerifications('PENDING');
      expect(
        pendingAfter.items.some(
          (item) =>
            item.id === approveCandidate.verificationId ||
            item.id === rejectCandidate.verificationId,
        ),
      ).toBe(false);
    } finally {
      // Revoke the two temporary student sessions best-effort.
      for (const token of [approvedToken, rejectedToken]) {
        if (token) {
          try {
            await fetch(`${origin}/api/v1/auth/logout`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            });
          } catch {
            // Preserve the main assertion result.
          }
        }
      }
      if (cookie) {
        try {
          await api.logout();
        } catch {
          // Preserve the main assertion result.
        }
      }
    }
  }, 30000);
});
