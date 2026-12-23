import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  DEFAULT_RATE_LIMIT_OPTIONS,
  RATE_LIMIT_OPTIONS,
  RATE_LIMIT_POLICIES,
  RateLimitPolicies,
  RateLimitPolicyName,
  RateLimitServiceOptions,
} from './rate-limit.types';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly maxBuckets: number;
  private readonly sweepIntervalMs: number;
  private lastSweepAt = Number.NEGATIVE_INFINITY;

  constructor(
    @Inject(RATE_LIMIT_POLICIES) private readonly policies: RateLimitPolicies,
    @Optional()
    @Inject(RATE_LIMIT_OPTIONS)
    options?: Partial<RateLimitServiceOptions>,
  ) {
    this.maxBuckets = Math.max(1, Math.floor(options?.maxBuckets ?? DEFAULT_RATE_LIMIT_OPTIONS.maxBuckets));
    this.sweepIntervalMs = Math.max(0, options?.sweepIntervalMs ?? DEFAULT_RATE_LIMIT_OPTIONS.sweepIntervalMs);
  }

  consume(policyName: RateLimitPolicyName, identity: string, now = Date.now()): RateLimitDecision {
    const rule = this.policies[policyName];
    if (!rule) {
      throw new Error(`Unknown rate-limit policy: ${String(policyName)}`);
    }
    const key = `${policyName}:${identity}`;
    let bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (!bucket) {
        this.maybeSweep(now);
        if (this.buckets.size >= this.maxBuckets) {
          // Bounded memory, fail closed for unseen identities until a sweep frees capacity.
          return {
            allowed: false,
            remaining: 0,
            resetAt: now + rule.windowMs,
            retryAfterSeconds: Math.max(1, Math.ceil(rule.windowMs / 1000)),
          };
        }
      }
      bucket = { count: 0, resetAt: now + rule.windowMs };
      this.buckets.set(key, bucket);
    }
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    if (bucket.count >= rule.limit) {
      return { allowed: false, remaining: 0, resetAt: bucket.resetAt, retryAfterSeconds };
    }
    bucket.count += 1;
    return {
      allowed: true,
      remaining: rule.limit - bucket.count,
      resetAt: bucket.resetAt,
      retryAfterSeconds: 0,
    };
  }

  private maybeSweep(now: number): void {
    if (now - this.lastSweepAt < this.sweepIntervalMs) {
      return;
    }
    this.lastSweepAt = now;
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(key);
      }
    }
  }
}

export { RATE_LIMIT_OPTIONS, RATE_LIMIT_POLICIES };
