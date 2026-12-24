import { parseEnv } from './env';

describe('parseEnv', () => {
  const databaseUrl = 'postgresql://book_app:secret@localhost:5432/book_test?schema=public';

  it('applies safe development defaults for optional values', () => {
    expect(parseEnv({ NODE_ENV: 'development', DATABASE_URL: databaseUrl })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: databaseUrl,
      WECHAT_LOGIN_DRIVER: 'fake',
      CONTENT_SECURITY_DRIVER: 'fake',
      CAMPUS_VERIFIER_DRIVER: 'fake',
      SESSION_TTL_HOURS: 168,
      ADMIN_SESSION_TTL_MINUTES: 120,
      IDEMPOTENCY_TTL_HOURS: 24,
      TRUST_PROXY_HOPS: 0,
      APP_TIMEZONE: 'Asia/Shanghai',
      ROSTER_HASH_SECRET: 'shuxiang-dev-roster-secret-change-me',
      UPLOAD_DIR: 'uploads',
    });
  });

  it('requires DATABASE_URL', () => {
    expect(() => parseEnv({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/);
  });

  it('refuses the fake WeChat driver in production', () => {
    expect(() =>
      parseEnv({ NODE_ENV: 'production', DATABASE_URL: databaseUrl, WECHAT_LOGIN_DRIVER: 'fake' }),
    ).toThrow(/production/i);
  });

  it.each([
    [{ PORT: '0' }, /PORT/],
    [{ PORT: 'not-a-number' }, /PORT/],
    [{ SESSION_TTL_HOURS: '-1' }, /SESSION_TTL_HOURS/],
    [{ IDEMPOTENCY_TTL_HOURS: '0' }, /IDEMPOTENCY_TTL_HOURS/],
    [{ ADMIN_SESSION_TTL_MINUTES: '0' }, /ADMIN_SESSION_TTL_MINUTES/],
    [{ TRUST_PROXY_HOPS: '-1' }, /TRUST_PROXY_HOPS/],
    [{ TRUST_PROXY_HOPS: '11' }, /TRUST_PROXY_HOPS/],
    [{ TRUST_PROXY_HOPS: '1.5' }, /TRUST_PROXY_HOPS/],
    [{ TRUST_PROXY_HOPS: 'proxy' }, /TRUST_PROXY_HOPS/],
    [{ WECHAT_LOGIN_DRIVER: 'magic' }, /WECHAT_LOGIN_DRIVER/],
    [{ CAMPUS_VERIFIER_DRIVER: 'magic' }, /CAMPUS_VERIFIER_DRIVER/],
    [{ CONTENT_SECURITY_DRIVER: 'magic' }, /CONTENT_SECURITY_DRIVER/],
  ])('rejects invalid configuration %j', (override, expected) => {
    expect(() =>
      parseEnv({ NODE_ENV: 'test', DATABASE_URL: databaseUrl, ...override }),
    ).toThrow(expected);
  });

  it.each(['invite', 'manual'] as const)('accepts the %s campus verifier in non-production', (driver) => {
    expect(
      parseEnv({ NODE_ENV: 'development', DATABASE_URL: databaseUrl, CAMPUS_VERIFIER_DRIVER: driver })
        .CAMPUS_VERIFIER_DRIVER,
    ).toBe(driver);
  });

  it('accepts a bounded trusted proxy hop count', () => {
    expect(
      parseEnv({ NODE_ENV: 'development', DATABASE_URL: databaseUrl, TRUST_PROXY_HOPS: '1' })
        .TRUST_PROXY_HOPS,
    ).toBe(1);
  });
});
