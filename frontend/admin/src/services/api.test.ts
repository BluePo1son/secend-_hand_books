import { describe, expect, it, vi } from 'vitest';
import { ApiError, createAdminApi } from './api';

describe('admin API client', () => {
  it('loads readiness through /health/ready with the configured base URL', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: { status: 'ok', service: 'shuxiang-api', database: 'up' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const api = createAdminApi({ baseUrl: 'http://localhost:3000/', fetchImpl });

    await expect(api.getReadiness()).resolves.toEqual({
      status: 'ok',
      service: 'shuxiang-api',
      database: 'up',
    });
    expect(fetchImpl).toHaveBeenCalledWith('http://localhost:3000/health/ready', {
      headers: { Accept: 'application/json' },
    });
  });

  it('surfaces the structured API error when the API is unavailable', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 'DATABASE_UNAVAILABLE',
            message: '数据库暂不可用',
            requestId: 'req-1',
          },
        }),
        { status: 503, headers: { 'content-type': 'application/json' } },
      ),
    );
    const api = createAdminApi({ baseUrl: 'http://localhost:3000', fetchImpl });

    const error = await api.getReadiness().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 503,
      code: 'DATABASE_UNAVAILABLE',
      message: '数据库暂不可用',
      requestId: 'req-1',
    });
  });
});

