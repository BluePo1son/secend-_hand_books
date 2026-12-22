import { parseEnv } from './env';

describe('parseEnv', () => {
  const databaseUrl = 'postgresql://book_app:secret@localhost:5432/book_test?schema=public';

  it('applies safe development defaults for optional values', () => {
    expect(parseEnv({ NODE_ENV: 'development', DATABASE_URL: databaseUrl })).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: databaseUrl,
      WECHAT_LOGIN_DRIVER: 'fake',
      SESSION_TTL_HOURS: 168,
      IDEMPOTENCY_TTL_HOURS: 24,
      APP_TIMEZONE: 'Asia/Shanghai',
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
    [{ WECHAT_LOGIN_DRIVER: 'magic' }, /WECHAT_LOGIN_DRIVER/],
  ])('rejects invalid configuration %j', (override, expected) => {
    expect(() =>
      parseEnv({ NODE_ENV: 'test', DATABASE_URL: databaseUrl, ...override }),
    ).toThrow(expected);
  });
});

