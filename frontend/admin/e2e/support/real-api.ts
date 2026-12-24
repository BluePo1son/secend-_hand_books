import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { request as playwrightRequest, type APIRequestContext } from '@playwright/test';

export interface E2ECredentials {
  adminPassword: string;
  operatorPassword: string;
  inviteCode: string;
}

export function credentialsFromEnv(): E2ECredentials {
  const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? '';
  const operatorPassword = process.env.E2E_OPERATOR_PASSWORD ?? '';
  const inviteCode = process.env.E2E_INVITE_CODE ?? '';
  if (!adminPassword || !operatorPassword || !inviteCode) {
    throw new Error('E2E requires E2E_ADMIN_PASSWORD, E2E_OPERATOR_PASSWORD and E2E_INVITE_CODE for the isolated test database.');
  }
  return { adminPassword, operatorPassword, inviteCode };
}

export const E2E_ORIGIN =
  process.env.E2E_BASE_URL ?? `http://127.0.0.1:${process.env.E2E_WEB_PORT ?? '5174'}`;

interface RawJson {
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string; requestId?: string };
}

export async function studentCall<T = RawJson>(
  token: string,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: T }> {
  const response = await fetch(`${E2E_ORIGIN}/api/v1${path}`, {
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
  const parsed = (text ? JSON.parse(text) : {}) as T;
  return { status: response.status, data: parsed };
}

export interface StudentSession {
  token: string;
  user: { id: string; nickname: string; status: string; campusVerificationStatus: string };
}

export async function createStudent(label: string, inviteCode: string, runId: string): Promise<StudentSession> {
  const login = await studentCall<{ data: { token: string } }>('', 'POST', '/auth/wechat-login', {
    code: `e2e-${label}-${runId}`,
  });
  if (login.status !== 200 && login.status !== 201) {
    throw new Error(`Student login failed with HTTP ${login.status}`);
  }
  const token = login.data.data.token;
  const redeemed = await studentCall(token, 'POST', '/verification/invite-codes/redeem', { code: inviteCode });
  if (redeemed.status !== 200 && redeemed.status !== 201) {
    throw new Error(`Invite redemption failed with HTTP ${redeemed.status}`);
  }
  const me = await studentCall<{ data: StudentSession['user'] }>(token, 'GET', '/me');
  if (me.status !== 200) {
    throw new Error(`Student profile failed with HTTP ${me.status}`);
  }
  return { token, user: me.data.data };
}

/** 最小 JPEG 头字节：仅需通过服务端魔数校验，不参与展示。 */
const E2E_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
]);

export async function uploadListingImage(token: string): Promise<string> {
  const context = await playwrightRequest.newContext({ baseURL: E2E_ORIGIN });
  try {
    const response = await context.post('/api/v1/listings/images', {
      headers: { Authorization: `Bearer ${token}` },
      multipart: {
        file: { name: 'e2e-book.jpg', mimeType: 'image/jpeg', buffer: E2E_JPEG_BYTES },
      },
    });
    if (response.status() !== 201) {
      throw new Error(
        `Listing image upload failed with HTTP ${response.status()}: ${await response.text()}`,
      );
    }
    const body = (await response.json()) as { data: { imageKey: string } };
    return body.data.imageKey;
  } finally {
    await context.dispose();
  }
}

export async function createListing(token: string, label: string, suffix: string): Promise<string> {
  const imageKey = await uploadListingImage(token);
  const response = await studentCall<{ data: { id: string } }>(token, 'POST', '/listings', {
    category: 'REFERENCE',
    title: `E2E ${label} ${suffix}`,
    originalPriceCents: 6600,
    priceCents: 3300,
    conditionLevel: 'LIKE_NEW_90',
    conditionNote: '仅供自动化浏览器测试使用的真实联调书目，请勿当作真实商品。',
    imageKeys: [imageKey],
  }, { 'Idempotency-Key': randomUUID() });
  if (response.status !== 201) {
    throw new Error(`Listing creation failed with HTTP ${response.status}`);
  }
  return response.data.data.id;
}

export async function createReport(token: string, listingId: string, detail: string): Promise<string> {
  const response = await studentCall<{ data: { id: string } }>(token, 'POST', '/reports', {
    targetType: 'LISTING',
    targetId: listingId,
    reasonCode: 'FRAUD',
    detail,
  }, { 'Idempotency-Key': randomUUID() });
  if (response.status !== 201) {
    throw new Error(`Report creation failed with HTTP ${response.status}`);
  }
  return response.data.data.id;
}

export async function createAppeal(token: string, caseId: string, statement: string): Promise<string> {
  const response = await studentCall<{ data: { id: string } }>(
    token,
    'POST',
    `/enforcement-cases/${caseId}/appeals`,
    { statement },
  );
  if (response.status !== 201) {
    throw new Error(`Appeal creation failed with HTTP ${response.status}`);
  }
  return response.data.data.id;
}

export async function createSuperAdminContext(password: string): Promise<APIRequestContext> {
  const context = await playwrightRequest.newContext({
    baseURL: E2E_ORIGIN,
    extraHTTPHeaders: { 'x-requested-with': 'shuxiang-admin' },
  });
  const login = await context.post('/api/v1/admin/auth/login', {
    data: { username: 'admin', password },
  });
  if (!login.ok()) {
    await context.dispose();
    throw new Error(`Admin fixture login failed with HTTP ${login.status()}`);
  }
  return context;
}

export const enforcementFields = {
  reasonCode: 'PROHIBITED_BOOK',
  reasonDetail: 'E2E 真实接口夹具：核实违规后执行处置，留存原因与依据。',
  ruleBasis: 'E2E 测试规则依据：违规内容需人工复核并留痕。',
  evidenceRefs: ['E2E 文本引用，不包含附件'],
};

export async function forceRemoveListing(
  admin: APIRequestContext,
  listingId: string,
  reportId: string,
): Promise<{ caseId: string; reportId: string }> {
  const enforced = await admin.post(`/api/v1/admin/listings/${listingId}/permanently-remove`, {
    headers: { 'Idempotency-Key': randomUUID() },
    data: { ...enforcementFields, reportId },
  });
  if (enforced.status() !== 201) {
    throw new Error(`Fixture permanent-remove failed with HTTP ${enforced.status()}`);
  }
  const enforcedBody = (await enforced.json()) as { data: { id: string } };
  const resolved = await admin.post(`/api/v1/admin/reports/${reportId}/resolve`, {
    data: { status: 'RESOLVED', resolutionNote: 'E2E 夹具：举报属实并已处置。' },
  });
  if (!resolved.ok()) {
    throw new Error(`Fixture report resolution failed with HTTP ${resolved.status()}`);
  }
  return { caseId: enforcedBody.data.id, reportId };
}
