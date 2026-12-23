import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifiedUser = {
  id: '11111111-1111-4111-8111-111111111111',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
} as const;

let storage: Map<string, unknown>;

beforeEach(() => {
  vi.resetModules();
  storage = new Map();
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: vi.fn(),
    reLaunch: vi.fn(),
    redirectTo: vi.fn(),
  };
});

describe('safe authentication return targets', () => {
  it('stores a safe internal detail target once and consumes it on the next read', async () => {
    const {
      AUTH_RETURN_TARGET_KEY,
      buildDetailReturnTarget,
      consumeAuthReturnTarget,
      rememberAuthReturnTarget,
    } = await import('../miniprogram/state/auth-return');
    const target = buildDetailReturnTarget('detail-id');

    expect(target).toBe('/pages/detail/index?id=detail-id');
    expect(rememberAuthReturnTarget(target)).toBe(target);
    expect(storage.get(AUTH_RETURN_TARGET_KEY)).toBe(target);
    expect(consumeAuthReturnTarget()).toBe(target);
    expect(storage.has(AUTH_RETURN_TARGET_KEY)).toBe(false);
    expect(consumeAuthReturnTarget()).toBeNull();
  });

  it('rejects external, non-whitelisted, malformed and multi-parameter targets', async () => {
    const { rememberAuthReturnTarget, sanitizeAuthReturnTarget } = await import(
      '../miniprogram/state/auth-return'
    );
    const rejected = [
      '',
      'https://evil.example/steal',
      '//evil.example/pages/detail/index?id=1',
      'javascript:alert(1)',
      '/pages/home/index',
      '/pages/detail/index',
      '/pages/detail/index?id=',
      '/pages/detail/index?id=../secret',
      '/pages/detail/index?id=1&redirect=https://evil.example',
      '/pages/detail/index?id=1#fragment',
      '/pages\\detail\\index?id=1',
    ];
    for (const value of rejected) {
      expect(sanitizeAuthReturnTarget(value), value).toBeNull();
      expect(rememberAuthReturnTarget(value), value).toBeNull();
    }
    expect(storage.size).toBe(0);
  });

  it('returns to the pending detail only after verification and consumes it safely', async () => {
    const { rememberAuthReturnTarget } = await import('../miniprogram/state/auth-return');
    const { postAuthUrlFor } = await import('../miniprogram/state/session');
    const target = '/pages/detail/index?id=detail-1';
    rememberAuthReturnTarget(target);

    expect(
      postAuthUrlFor({ ...verifiedUser, campusVerificationStatus: 'UNVERIFIED' }),
    ).toBe('/pages/verification/index');
    expect(storage.get('shuxiang.auth.return-target')).toBe(target);

    expect(postAuthUrlFor(verifiedUser)).toBe(target);
    expect(storage.has('shuxiang.auth.return-target')).toBe(false);
    expect(postAuthUrlFor(verifiedUser)).toBe('/pages/home/index');
  });
});
