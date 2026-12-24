import type {
  AdminAppealItem,
  AdminEnforcementCase,
  AdminListingDetail,
  AdminListingItem,
  AdminOverview,
  AdminPage,
  AdminReportItem,
  AdminReservationDetail,
  AdminReservationItem,
  AdminUser,
  AdminUserDetail,
  AdminUserItem,
  AuditExportParams,
  AuditLogPage,
  AuditLogQueryParams,
  BanUserResult,
  BookingSettings,
  CreateInviteCodeInput,
  CreateLocationInput,
  CreatedInviteCode,
  InviteCodeItem,
  LocationItem,
  LoginResult,
  EnforcementFieldsInput,
  GovAppealStatus,
  GovReportStatus,
  GovScanStatus,
  UpdateLocationInput,
  UnbanUserResult,
  VerificationItem,
  VerificationReviewResult,
  VerificationStatus,
} from './types';

export const ADMIN_CSRF_HEADER = 'x-requested-with';
export const ADMIN_CSRF_VALUE = 'shuxiang-admin';
export const ADMIN_AUTH_PATH = '/api/v1/admin';

export interface Readiness {
  status: 'ok';
  service: 'shuxiang-api';
  database: 'up';
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
    details?: unknown;
  };
}

interface SuccessEnvelope<T> {
  data?: T;
  meta?: unknown;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  idempotencyKey?: string;
}

export function createAdminApi(options: { baseUrl?: string; fetchImpl?: FetchLike } = {}) {
  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function requestEnvelope<T>(path: string, requestOptions: RequestOptions = {}): Promise<{ data: T; meta: Record<string, unknown> }> {
    const method = requestOptions.method ?? 'GET';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (requestOptions.body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (method !== 'GET') {
      headers[ADMIN_CSRF_HEADER] = ADMIN_CSRF_VALUE;
    }
    if (requestOptions.idempotencyKey) {
      headers['Idempotency-Key'] = requestOptions.idempotencyKey;
    }
    const init: RequestInit = { method, headers, credentials: 'include' };
    if (requestOptions.body !== undefined) {
      init.body = JSON.stringify(requestOptions.body);
    }

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, init);
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      throw new ApiError('无法连接后端服务，请确认 API 已启动或稍后重试', 0, 'NETWORK_ERROR');
    }

    let text = '';
    try {
      text = await response.text();
    } catch {
      throw new ApiError('服务返回了无法解析的响应', response.status, 'INVALID_RESPONSE');
    }

    let payload: (SuccessEnvelope<T> & ErrorEnvelope) | undefined;
    if (text) {
      try {
        payload = JSON.parse(text) as SuccessEnvelope<T> & ErrorEnvelope;
      } catch {
        if (response.ok) {
          throw new ApiError('服务返回了无法解析的响应', response.status, 'INVALID_RESPONSE');
        }
      }
    }

    if (!response.ok) {
      throw new ApiError(
        payload?.error?.message ?? `请求失败（HTTP ${response.status}）`,
        response.status,
        payload?.error?.code ?? 'REQUEST_FAILED',
        payload?.error?.requestId,
        payload?.error?.details,
      );
    }
    if (!text || response.status === 204) {
      return { data: undefined as T, meta: {} };
    }
    if (!payload || typeof payload !== 'object' || !('data' in payload)) {
      throw new ApiError('服务返回了无法解析的响应', response.status, 'INVALID_RESPONSE');
    }
    return { data: payload.data as T, meta: (payload.meta as Record<string, unknown> | undefined) ?? {} };
  }

  async function request<T>(path: string, requestOptions: RequestOptions = {}): Promise<T> {
    return (await requestEnvelope<T>(path, requestOptions)).data;
  }

  return {
    getReadiness(): Promise<Readiness> {
      return request<Readiness>('/health/ready');
    },

    login(username: string, password: string): Promise<LoginResult> {
      return request<LoginResult>(`${ADMIN_AUTH_PATH}/auth/login`, {
        method: 'POST',
        body: { username, password },
      });
    },

    logout(): Promise<void> {
      return request<void>(`${ADMIN_AUTH_PATH}/auth/logout`, { method: 'POST' });
    },

    getMe(): Promise<AdminUser> {
      return request<AdminUser>(`${ADMIN_AUTH_PATH}/auth/me`);
    },

    getOverview(params: { from?: string; to?: string } = {}): Promise<AdminOverview> {
      return request<AdminOverview>(`${ADMIN_AUTH_PATH}/overview${buildQuery(params)}`);
    },

    listAdminListings(
      params: {
        q?: string;
        status?: string;
        category?: string;
        sellerId?: string;
        from?: string;
        to?: string;
        cursor?: string;
        limit?: number;
      } = {},
    ): Promise<AdminPage<AdminListingItem>> {
      return requestPage<AdminListingItem>(`${ADMIN_AUTH_PATH}/listings`, params);
    },

    getAdminListing(id: string): Promise<AdminListingDetail> {
      return request<AdminListingDetail>(`${ADMIN_AUTH_PATH}/listings/${encodeURIComponent(id)}`);
    },

    listAdminUsers(
      params: {
        q?: string;
        id?: string;
        status?: string;
        verification?: string;
        from?: string;
        to?: string;
        cursor?: string;
        limit?: number;
      } = {},
    ): Promise<AdminPage<AdminUserItem>> {
      return requestPage<AdminUserItem>(`${ADMIN_AUTH_PATH}/users`, params);
    },

    getAdminUser(id: string): Promise<AdminUserDetail> {
      return request<AdminUserDetail>(`${ADMIN_AUTH_PATH}/users/${encodeURIComponent(id)}`);
    },

    listAdminReservations(
      params: {
        status?: string;
        listingId?: string;
        buyerId?: string;
        sellerId?: string;
        from?: string;
        to?: string;
        slotDate?: string;
        cursor?: string;
        limit?: number;
      } = {},
    ): Promise<AdminPage<AdminReservationItem>> {
      return requestPage<AdminReservationItem>(`${ADMIN_AUTH_PATH}/reservations`, params);
    },

    getAdminReservation(id: string): Promise<AdminReservationDetail> {
      return request<AdminReservationDetail>(
        `${ADMIN_AUTH_PATH}/reservations/${encodeURIComponent(id)}`,
      );
    },

    listVerifications(
      status?: VerificationStatus | 'ALL',
      params: { cursor?: string; limit?: number } = {},
    ): Promise<AdminPage<VerificationItem>> {
      const query: Record<string, string | number | undefined> = { ...params };
      if (status && status !== 'ALL') {
        query.status = status;
      }
      return requestPage<VerificationItem>(`${ADMIN_AUTH_PATH}/verifications`, query);
    },

    approveVerification(id: string): Promise<VerificationReviewResult> {
      return request<VerificationReviewResult>(
        `${ADMIN_AUTH_PATH}/verifications/${encodeURIComponent(id)}/approve`,
        { method: 'POST', body: {} },
      );
    },

    rejectVerification(id: string, reason: string): Promise<VerificationReviewResult> {
      return request<VerificationReviewResult>(
        `${ADMIN_AUTH_PATH}/verifications/${encodeURIComponent(id)}/reject`,
        { method: 'POST', body: { reason } },
      );
    },

    listInviteCodes(
      params: { cursor?: string; limit?: number } = {},
    ): Promise<AdminPage<InviteCodeItem>> {
      return requestPage<InviteCodeItem>(`${ADMIN_AUTH_PATH}/invite-codes`, params);
    },

    createInviteCode(input: CreateInviteCodeInput): Promise<CreatedInviteCode> {
      return request<CreatedInviteCode>(`${ADMIN_AUTH_PATH}/invite-codes`, {
        method: 'POST',
        body: input,
      });
    },

    setInviteCodeEnabled(id: string, enabled: boolean): Promise<InviteCodeItem> {
      return request<InviteCodeItem>(
        `${ADMIN_AUTH_PATH}/invite-codes/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: { enabled } },
      );
    },

    listLocations(
      params: { cursor?: string; limit?: number } = {},
    ): Promise<AdminPage<LocationItem>> {
      return requestPage<LocationItem>(`${ADMIN_AUTH_PATH}/locations`, params);
    },

    createLocation(input: CreateLocationInput): Promise<LocationItem> {
      return request<LocationItem>(`${ADMIN_AUTH_PATH}/locations`, {
        method: 'POST',
        body: input,
      });
    },

    updateLocation(id: string, input: UpdateLocationInput): Promise<LocationItem> {
      return request<LocationItem>(`${ADMIN_AUTH_PATH}/locations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
      });
    },

    getBookingSettings(): Promise<BookingSettings> {
      return request<BookingSettings>(`${ADMIN_AUTH_PATH}/settings/booking`);
    },

    updateBookingSettings(input: Partial<BookingSettings>): Promise<BookingSettings> {
      return request<BookingSettings>(`${ADMIN_AUTH_PATH}/settings/booking`, {
        method: 'PATCH',
        body: input,
      });
    },

    listReports(params: { status?: GovReportStatus; scanStatus?: GovScanStatus; cursor?: string; limit?: number } = {}): Promise<AdminPage<AdminReportItem>> {
      return requestPage(`${ADMIN_AUTH_PATH}/reports`, params);
    },

    resolveReport(id: string, input: { status: 'RESOLVED' | 'DISMISSED'; resolutionNote: string }): Promise<AdminReportItem> {
      return request<AdminReportItem>(`${ADMIN_AUTH_PATH}/reports/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: input });
    },

    enforceListing(id: string, action: 'force-delist' | 'permanently-remove', input: EnforcementFieldsInput, idempotencyKey: string, reportId?: string): Promise<AdminEnforcementCase> {
      return request<AdminEnforcementCase>(`${ADMIN_AUTH_PATH}/listings/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: reportId ? { ...input, reportId } : input, idempotencyKey });
    },

    listAppeals(params: { status?: GovAppealStatus; scanStatus?: GovScanStatus; cursor?: string; limit?: number } = {}): Promise<AdminPage<AdminAppealItem>> {
      return requestPage(`${ADMIN_AUTH_PATH}/appeals`, params);
    },

    decideAppeal(id: string, input: { decision: 'ACCEPTED' | 'REJECTED'; decisionNote: string; restorationStatus?: 'ON_SALE' | 'FORCE_DELISTED' }): Promise<AdminAppealItem> {
      return request<AdminAppealItem>(`${ADMIN_AUTH_PATH}/appeals/${encodeURIComponent(id)}/decide`, { method: 'POST', body: input });
    },

    banUser(id: string, input: EnforcementFieldsInput): Promise<BanUserResult> {
      return request<BanUserResult>(`${ADMIN_AUTH_PATH}/users/${encodeURIComponent(id)}/ban`, { method: 'POST', body: input });
    },

    unbanUser(id: string): Promise<UnbanUserResult> {
      return request<UnbanUserResult>(`${ADMIN_AUTH_PATH}/users/${encodeURIComponent(id)}/unban`, { method: 'POST', body: {} });
    },

    async listAuditLogs(params: AuditLogQueryParams = {}): Promise<AuditLogPage> {
      const payload = await requestEnvelope<AuditLogPage>(`${ADMIN_AUTH_PATH}/audit-logs${buildQuery(params)}`);
      return { items: payload.data.items, nextCursor: payload.data.nextCursor };
    },

    async exportAuditLogs(params: AuditExportParams): Promise<{ filename: string; blob: Blob }> {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}${ADMIN_AUTH_PATH}/audit-logs/export${buildQuery(params)}`, {
          method: 'GET',
          headers: { Accept: 'text/csv' },
          credentials: 'include',
        });
      } catch {
        throw new ApiError('无法连接后端服务，请确认 API 已启动或稍后重试', 0, 'NETWORK_ERROR');
      }
      if (!response.ok) {
        let payload: ErrorEnvelope | undefined;
        try {
          payload = (await response.json()) as ErrorEnvelope;
        } catch {
          payload = undefined;
        }
        throw new ApiError(
          payload?.error?.message ?? `请求失败（HTTP ${response.status}）`,
          response.status,
          payload?.error?.code ?? 'REQUEST_FAILED',
          payload?.error?.requestId,
          payload?.error?.details,
        );
      }
      const disposition = response.headers.get('content-disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(disposition);
      return {
        filename: match?.[1] ?? `audit-logs-${params.from}_${params.to}.csv`,
        blob: await response.blob(),
      };
    },
  };

  function buildQuery(params: object): string {
    const query = Object.entries(params as Record<string, string | number | undefined>)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
      .join('&');
    return query ? `?${query}` : '';
  }

  async function requestPage<T>(path: string, params: Record<string, string | number | undefined>): Promise<AdminPage<T>> {
    const payload = await requestEnvelope<{ items: T[]; nextCursor: string | null }>(`${path}${buildQuery(params)}`);
    if (typeof payload.meta.total !== 'number') {
      throw new ApiError('服务返回的分页总数缺失', 200, 'INVALID_RESPONSE');
    }
    return {
      items: payload.data.items,
      nextCursor: payload.data.nextCursor,
      total: payload.meta.total,
    };
  }
}

export type AdminApi = ReturnType<typeof createAdminApi>;

export const adminApi = createAdminApi({
  // Always same-origin relative paths so the HttpOnly cookie works through the Vite proxy.
  baseUrl: '',
});
