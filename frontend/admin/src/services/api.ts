import type {
  AdminUser,
  BookingSettings,
  CreateInviteCodeInput,
  CreateLocationInput,
  CreatedInviteCode,
  InviteCodeItem,
  LocationItem,
  LoginResult,
  UpdateLocationInput,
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
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
}

export function createAdminApi(options: { baseUrl?: string; fetchImpl?: FetchLike } = {}) {
  const baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request<T>(path: string, requestOptions: RequestOptions = {}): Promise<T> {
    const method = requestOptions.method ?? 'GET';
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (requestOptions.body !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (method !== 'GET') {
      headers[ADMIN_CSRF_HEADER] = ADMIN_CSRF_VALUE;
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
      return undefined as T;
    }
    if (!payload || typeof payload !== 'object' || !('data' in payload)) {
      throw new ApiError('服务返回了无法解析的响应', response.status, 'INVALID_RESPONSE');
    }
    return payload.data as T;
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

    listVerifications(status?: VerificationStatus | 'ALL'): Promise<{ items: VerificationItem[] }> {
      const query = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
      return request<{ items: VerificationItem[] }>(`${ADMIN_AUTH_PATH}/verifications${query}`);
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

    listInviteCodes(): Promise<{ items: InviteCodeItem[] }> {
      return request<{ items: InviteCodeItem[] }>(`${ADMIN_AUTH_PATH}/invite-codes`);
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

    listLocations(): Promise<{ items: LocationItem[] }> {
      return request<{ items: LocationItem[] }>(`${ADMIN_AUTH_PATH}/locations`);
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
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;

export const adminApi = createAdminApi({
  // Always same-origin relative paths so the HttpOnly cookie works through the Vite proxy.
  baseUrl: '',
});
