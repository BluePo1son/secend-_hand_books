export type NodeEnvironment = 'development' | 'test' | 'production';
export type CampusVerifierDriver = 'fake' | 'invite' | 'manual';

export interface Env {
  NODE_ENV: NodeEnvironment;
  PORT: number;
  DATABASE_URL: string;
  WECHAT_LOGIN_DRIVER: 'fake';
  CONTENT_SECURITY_DRIVER: 'fake';
  CAMPUS_VERIFIER_DRIVER: CampusVerifierDriver;
  SESSION_TTL_HOURS: number;
  ADMIN_SESSION_TTL_MINUTES: number;
  IDEMPOTENCY_TTL_HOURS: number;
  TRUST_PROXY_HOPS: number;
  APP_TIMEZONE: string;
  ROSTER_HASH_SECRET: string;
  /** 卖家实拍图本地存储根目录；对外通过 /uploads/... 静态访问。 */
  UPLOAD_DIR: string;
}

function requiredString(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${key} is required`);
  }
  return value.trim();
}

function positiveInteger(
  raw: Record<string, unknown>,
  key: string,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const value = raw[key];
  if (value === undefined || value === '') {
    return fallback;
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error(`${key} must be an integer`);
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > max) {
    throw new Error(`${key} must be a positive integer`);
  }
  return parsed;
}

function parseNodeEnv(raw: Record<string, unknown>): NodeEnvironment {
  const value = raw.NODE_ENV ?? 'development';
  if (value !== 'development' && value !== 'test' && value !== 'production') {
    throw new Error('NODE_ENV must be development, test, or production');
  }
  return value;
}

function parseTimezone(raw: Record<string, unknown>): string {
  const timezone = typeof raw.APP_TIMEZONE === 'string' && raw.APP_TIMEZONE.trim() ? raw.APP_TIMEZONE.trim() : 'Asia/Shanghai';
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone }).format();
  } catch {
    throw new Error('APP_TIMEZONE must be a valid IANA timezone');
  }
  return timezone;
}

export function parseTrustProxyHops(raw: unknown): number {
  if (raw === undefined || raw === '') {
    return 0;
  }
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 10');
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10) {
    throw new Error('TRUST_PROXY_HOPS must be an integer between 0 and 10');
  }
  return parsed;
}

export function parseEnv(raw: Record<string, unknown>): Env {
  const NODE_ENV = parseNodeEnv(raw);
  const DATABASE_URL = requiredString(raw, 'DATABASE_URL');
  const PORT = positiveInteger(raw, 'PORT', 3000, 65535);
  const SESSION_TTL_HOURS = positiveInteger(raw, 'SESSION_TTL_HOURS', 168);
  const ADMIN_SESSION_TTL_MINUTES = positiveInteger(raw, 'ADMIN_SESSION_TTL_MINUTES', 120);
  const IDEMPOTENCY_TTL_HOURS = positiveInteger(raw, 'IDEMPOTENCY_TTL_HOURS', 24);
  const TRUST_PROXY_HOPS = parseTrustProxyHops(raw.TRUST_PROXY_HOPS);
  const driver = raw.WECHAT_LOGIN_DRIVER ?? 'fake';
  if (driver !== 'fake') {
    throw new Error('WECHAT_LOGIN_DRIVER=wechat is not implemented in M1');
  }
  if ((raw.CONTENT_SECURITY_DRIVER ?? 'fake') !== 'fake') {
    throw new Error('CONTENT_SECURITY_DRIVER must be fake in M2');
  }
  const campusDriver = raw.CAMPUS_VERIFIER_DRIVER ?? 'fake';
  if (campusDriver !== 'fake' && campusDriver !== 'invite' && campusDriver !== 'manual') {
    throw new Error('CAMPUS_VERIFIER_DRIVER must be fake, invite, or manual');
  }
  if (NODE_ENV === 'production') {
    throw new Error('WECHAT_LOGIN_DRIVER=fake is not allowed in production');
  }
  const defaultRosterSecret = 'shuxiang-dev-roster-secret-change-me';
  const rawRosterSecret = typeof raw.ROSTER_HASH_SECRET === 'string' ? raw.ROSTER_HASH_SECRET.trim() : '';
  const ROSTER_HASH_SECRET = rawRosterSecret || defaultRosterSecret;
  const UPLOAD_DIR =
    typeof raw.UPLOAD_DIR === 'string' && raw.UPLOAD_DIR.trim().length > 0
      ? raw.UPLOAD_DIR.trim()
      : 'uploads';

  return {
    NODE_ENV,
    PORT,
    DATABASE_URL,
    WECHAT_LOGIN_DRIVER: driver,
    CONTENT_SECURITY_DRIVER: 'fake',
    CAMPUS_VERIFIER_DRIVER: campusDriver,
    SESSION_TTL_HOURS,
    ADMIN_SESSION_TTL_MINUTES,
    IDEMPOTENCY_TTL_HOURS,
    TRUST_PROXY_HOPS,
    APP_TIMEZONE: parseTimezone(raw),
    ROSTER_HASH_SECRET,
    UPLOAD_DIR,
  };
}
