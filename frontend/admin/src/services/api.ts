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
  };
}

export function createAdminApi(options: { baseUrl: string; fetchImpl?: FetchLike }) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async getReadiness(): Promise<Readiness> {
      const response = await fetchImpl(`${baseUrl}/health/ready`, {
        headers: { Accept: 'application/json' },
      });
      let payload: { data?: Readiness } & ErrorEnvelope;
      try {
        payload = (await response.json()) as { data?: Readiness } & ErrorEnvelope;
      } catch {
        throw new ApiError('服务返回了无法解析的响应', response.status, 'INVALID_RESPONSE');
      }
      if (!response.ok || !payload.data) {
        throw new ApiError(
          payload.error?.message ?? `请求失败（HTTP ${response.status}）`,
          response.status,
          payload.error?.code ?? 'REQUEST_FAILED',
          payload.error?.requestId,
        );
      }
      return payload.data;
    },
  };
}

export const adminApi = createAdminApi({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
});
