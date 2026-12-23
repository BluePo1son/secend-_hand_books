import { RateLimitService } from './rate-limit.service';
import { rateLimitPoliciesForEnv } from './rate-limit.types';

describe('RateLimitService bounded memory', () => {
  const policies = {
    ...rateLimitPoliciesForEnv('test'),
    wechatLogin: { limit: 1, windowMs: 1_000 },
  };

  it('fails closed for unseen identities at capacity instead of growing without bound', () => {
    const service = new RateLimitService(policies, { maxBuckets: 2, sweepIntervalMs: 1_000 });
    expect(service.consume('wechatLogin', 'client-a', 10_000).allowed).toBe(true);
    expect(service.consume('wechatLogin', 'client-b', 10_000).allowed).toBe(true);

    const atCapacity = service.consume('wechatLogin', 'client-c', 10_100);
    expect(atCapacity).toMatchObject({ allowed: false, remaining: 0, retryAfterSeconds: 1 });
    // A known identity is still evaluated against its own bucket.
    const repeatedKnown = service.consume('wechatLogin', 'client-a', 10_100);
    expect(repeatedKnown.allowed).toBe(false);
  });

  it('reclaims expired buckets on a later periodic sweep', () => {
    const service = new RateLimitService(policies, { maxBuckets: 2, sweepIntervalMs: 1_000 });
    expect(service.consume('wechatLogin', 'client-a', 10_000).allowed).toBe(true);
    expect(service.consume('wechatLogin', 'client-b', 10_000).allowed).toBe(true);
    expect(service.consume('wechatLogin', 'client-c', 10_500).allowed).toBe(false);

    // Both previous windows expired at 11_000, and the sweep interval has elapsed.
    expect(service.consume('wechatLogin', 'client-c', 11_000).allowed).toBe(true);
  });
});

