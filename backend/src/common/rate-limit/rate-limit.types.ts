import { SetMetadata } from '@nestjs/common';

export type RateLimitPolicyName =
  | 'wechatLogin'
  | 'studentVerify'
  | 'studentRegister'
  | 'studentLogin'
  | 'conversationOpen'
  | 'messageSend'
  | 'readReport'
  | 'reservationWrite'
  | 'adminLogin'
  | 'reportCreate'
  | 'appealCreate'
  | 'adminGovernanceWrite'
  | 'adminRead'
  | 'adminAuditExport'
  | 'listingImageUpload'
  | 'avatarUpload'
  | 'passwordChange';

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export type RateLimitPolicies = Record<RateLimitPolicyName, RateLimitRule>;

export const RATE_LIMIT_POLICY_KEY = 'rate_limit_policy';
export const RATE_LIMIT_POLICIES = Symbol('RATE_LIMIT_POLICIES');
export const RATE_LIMIT_OPTIONS = Symbol('RATE_LIMIT_OPTIONS');

export interface RateLimitServiceOptions {
  /** Hard ceiling on in-memory identity buckets for this process. */
  maxBuckets: number;
  /** Minimum interval between expired-bucket sweeps. */
  sweepIntervalMs: number;
}

export const DEFAULT_RATE_LIMIT_OPTIONS: RateLimitServiceOptions = {
  maxBuckets: 50_000,
  sweepIntervalMs: 1000,
};

export const RateLimit = (policy: RateLimitPolicyName) =>
  SetMetadata(RATE_LIMIT_POLICY_KEY, policy);

const MINUTE_MS = 60_000;

/**
 * Development/production defaults use a per-process fixed window.
 * Reservation write policies are reserved here so M4 controllers only need @RateLimit('reservationWrite').
 */
export const DEFAULT_RATE_LIMIT_POLICIES: RateLimitPolicies = {
  wechatLogin: { limit: 20, windowMs: MINUTE_MS },
  studentVerify: { limit: 10, windowMs: MINUTE_MS },
  studentRegister: { limit: 5, windowMs: MINUTE_MS },
  studentLogin: { limit: 30, windowMs: MINUTE_MS },
  conversationOpen: { limit: 30, windowMs: MINUTE_MS },
  messageSend: { limit: 30, windowMs: MINUTE_MS },
  readReport: { limit: 120, windowMs: MINUTE_MS },
  reservationWrite: { limit: 20, windowMs: MINUTE_MS },
  adminLogin: { limit: 30, windowMs: MINUTE_MS },
  reportCreate: { limit: 20, windowMs: MINUTE_MS },
  appealCreate: { limit: 10, windowMs: MINUTE_MS },
  adminGovernanceWrite: { limit: 120, windowMs: MINUTE_MS },
  adminRead: { limit: 300, windowMs: MINUTE_MS },
  adminAuditExport: { limit: 10, windowMs: MINUTE_MS },
  listingImageUpload: { limit: 30, windowMs: MINUTE_MS },
  avatarUpload: { limit: 10, windowMs: MINUTE_MS },
  passwordChange: { limit: 10, windowMs: MINUTE_MS },
};

/**
 * E2E/unit suites make many requests from one test account/IP. Keep the limiter active
 * but move the ceiling far above those fixtures; the 429 regression test injects its own low rule.
 */
export const TEST_RATE_LIMIT_POLICIES: RateLimitPolicies = {
  wechatLogin: { limit: 100_000, windowMs: MINUTE_MS },
  studentVerify: { limit: 100_000, windowMs: MINUTE_MS },
  studentRegister: { limit: 100_000, windowMs: MINUTE_MS },
  studentLogin: { limit: 100_000, windowMs: MINUTE_MS },
  conversationOpen: { limit: 100_000, windowMs: MINUTE_MS },
  messageSend: { limit: 100_000, windowMs: MINUTE_MS },
  readReport: { limit: 100_000, windowMs: MINUTE_MS },
  reservationWrite: { limit: 100_000, windowMs: MINUTE_MS },
  adminLogin: { limit: 100_000, windowMs: MINUTE_MS },
  reportCreate: { limit: 100_000, windowMs: MINUTE_MS },
  appealCreate: { limit: 100_000, windowMs: MINUTE_MS },
  adminGovernanceWrite: { limit: 100_000, windowMs: MINUTE_MS },
  adminRead: { limit: 100_000, windowMs: MINUTE_MS },
  adminAuditExport: { limit: 100_000, windowMs: MINUTE_MS },
  listingImageUpload: { limit: 100_000, windowMs: MINUTE_MS },
  avatarUpload: { limit: 100_000, windowMs: MINUTE_MS },
  passwordChange: { limit: 100_000, windowMs: MINUTE_MS },
};

export function rateLimitPoliciesForEnv(env: string | undefined): RateLimitPolicies {
  return env === 'test' ? TEST_RATE_LIMIT_POLICIES : DEFAULT_RATE_LIMIT_POLICIES;
}
