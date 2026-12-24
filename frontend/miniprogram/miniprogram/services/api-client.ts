export const SESSION_TOKEN_KEY = 'shuxiang.session.token';
export const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export type HttpMethod = 'GET' | 'POST' | 'PUT';

export type CampusVerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
export type UserStatus = 'ACTIVE' | 'BANNED';

export interface PublicUser {
  id: string;
  nickname: string;
  avatarKey: string;
  campusVerificationStatus: CampusVerificationStatus;
  status: UserStatus;
  studentIdMasked?: string | null;
  completedDeals?: number;
  onSaleCount?: number;
}

export interface StudentVerifyResult {
  verified: true;
  ticket: string;
  expiresAt: string;
  message: string;
}

export interface RegisterAccountInput {
  verificationTicket: string;
  password: string;
  confirmPassword: string;
  nickname?: string;
  avatarKey?: string;
  agreeTerms: boolean;
}

export interface LoginResult {
  token: string;
  user: PublicUser;
  nextStep: 'verification' | 'home';
}

export interface ApiStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface TransportRequest {
  url: string;
  method: HttpMethod;
  data?: unknown;
  headers: Record<string, string>;
}

export interface TransportResponse {
  statusCode: number;
  data: unknown;
}

export type ApiTransport = (request: TransportRequest) => Promise<TransportResponse>;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId?: string,
    readonly details?: unknown,
    /** True only when this response cleared the still-current stored session token. */
    readonly tokenInvalidated = false,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
    details?: unknown;
  };
}

export interface ApiRequestOptions {
  data?: unknown;
  token?: string;
  headers?: Record<string, string>;
  /** Read the bearer token from storage and fail locally when it is missing. */
  auth?: boolean;
}

export type ApiClient = ReturnType<typeof createApiClient>;

export function createApiClient(options: {
  baseUrl: string;
  transport: ApiTransport;
  storage: ApiStorage;
}) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  async function requestWithMeta<T, M = unknown>(
    method: HttpMethod,
    path: string,
    payload: ApiRequestOptions = {},
  ): Promise<{ data: T; meta: M }> {
    let token = payload.token;
    if (payload.auth === true) {
      const storedToken = options.storage.get(SESSION_TOKEN_KEY);
      if (!storedToken) {
        throw new ApiError('请先登录', 401, 'AUTH_REQUIRED');
      }
      token = storedToken;
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (payload.data !== undefined) {
      headers['content-type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (payload.headers) {
      Object.assign(headers, payload.headers);
    }

    let response: TransportResponse;
    try {
      response = await options.transport({
        url: `${baseUrl}${path}`,
        method,
        ...(payload?.data !== undefined ? { data: payload.data } : {}),
        headers,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      throw new ApiError('无法连接后端服务，请确认 API 已启动或稍后重试', 0, 'NETWORK_ERROR');
    }

    const envelope = (response.data ?? {}) as ({ data?: T; meta?: M } & ErrorEnvelope);
    if (response.statusCode >= 200 && response.statusCode < 300) {
      return { data: envelope.data as T, meta: envelope.meta as M };
    }

    const code = envelope.error?.code ?? 'REQUEST_FAILED';
    let tokenInvalidated = false;
    if (
      response.statusCode === 401 &&
      (code === 'AUTH_INVALID_SESSION' || code === 'AUTH_REQUIRED') &&
      token &&
      options.storage.get(SESSION_TOKEN_KEY) === token
    ) {
      options.storage.remove(SESSION_TOKEN_KEY);
      tokenInvalidated = true;
    }
    throw new ApiError(
      envelope.error?.message ?? `请求失败（HTTP ${response.statusCode}）`,
      response.statusCode,
      code,
      envelope.error?.requestId,
      envelope.error?.details,
      tokenInvalidated,
    );
  }

  async function request<T>(
    method: HttpMethod,
    path: string,
    payload: ApiRequestOptions = {},
  ): Promise<T> {
    return (await requestWithMeta<T>(method, path, payload)).data;
  }

  return {
    request,
    requestWithMeta,

    getToken(): string | null {
      return options.storage.get(SESSION_TOKEN_KEY);
    },

    async verifyStudentId(studentId: string): Promise<StudentVerifyResult> {
      return request<StudentVerifyResult>('POST', '/auth/student-verify', {
        data: { studentId },
      });
    },

    async registerAccount(input: RegisterAccountInput): Promise<LoginResult> {
      const result = await request<LoginResult>('POST', '/auth/register', { data: input });
      options.storage.set(SESSION_TOKEN_KEY, result.token);
      return result;
    },

    async loginWithPassword(studentId: string, password: string): Promise<LoginResult> {
      const result = await request<LoginResult>('POST', '/auth/login', {
        data: { studentId, password },
      });
      options.storage.set(SESSION_TOKEN_KEY, result.token);
      return result;
    },

    async updateMe(input: { nickname?: string; avatarKey?: string }): Promise<PublicUser> {
      return request<PublicUser>('PUT', '/me', { auth: true, data: input });
    },

    async changePassword(input: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<void> {
      await request<void>('POST', '/auth/change-password', { auth: true, data: input });
    },

    /** @deprecated Legacy development fixture adapter; not used by student-facing pages. */
    async loginWithWechatCode(code: string): Promise<LoginResult> {
      const result = await request<LoginResult>('POST', '/auth/wechat-login', { data: { code } });
      options.storage.set(SESSION_TOKEN_KEY, result.token);
      return result;
    },

    async getMe(): Promise<PublicUser> {
      return request<PublicUser>('GET', '/me', { auth: true });
    },

    async logout(): Promise<void> {
      const token = options.storage.get(SESSION_TOKEN_KEY);
      if (!token) {
        return;
      }
      try {
        await request<void>('POST', '/auth/logout', { token });
      } finally {
        if (options.storage.get(SESSION_TOKEN_KEY) === token) {
          options.storage.remove(SESSION_TOKEN_KEY);
        }
      }
    },
  };
}

export function createWxStorage(): ApiStorage {
  return {
    get(key) {
      const value: unknown = wx.getStorageSync(key);
      return typeof value === 'string' && value ? value : null;
    },
    set(key, value) {
      wx.setStorageSync(key, value);
    },
    remove(key) {
      wx.removeStorageSync(key);
    },
  };
}

export function createWxTransport(): ApiTransport {
  return (request) =>
    new Promise((resolve, reject) => {
      wx.request({
        url: request.url,
        method: request.method,
        data: request.data as WechatMiniprogram.IAnyObject | undefined,
        header: request.headers,
        timeout: DEFAULT_REQUEST_TIMEOUT_MS,
        success(response) {
          resolve({ statusCode: response.statusCode, data: response.data });
        },
        fail() {
          reject(new ApiError('无法连接后端服务，请确认 API 已启动或稍后重试', 0, 'NETWORK_ERROR'));
        },
      });
    });
}
