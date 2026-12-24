import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiExceptionFilter } from '../filters/api-exception.filter';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';
import {
  rateLimitPoliciesForEnv,
  RateLimit,
  RateLimitPolicies,
  RateLimitPolicyName,
} from './rate-limit.types';

class LimitedController {
  @RateLimit('messageSend')
  send(): void {}
}

function makeContext(request: Record<string, unknown>, response: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => LimitedController.prototype.send,
    getClass: () => LimitedController,
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;
}

describe('RateLimitGuard', () => {
  it('returns 429 RATE_LIMITED through ApiExceptionFilter after the policy limit is exceeded', () => {
    const policies: RateLimitPolicies = {
      ...rateLimitPoliciesForEnv('test'),
      messageSend: { limit: 2, windowMs: 60_000 },
    };
    const guard = new RateLimitGuard(new RateLimitService(policies), new Reflector());
    const response: Record<string, jest.Mock> = {
      setHeader: jest.fn(),
    };
    response.status = jest.fn().mockReturnValue(response);
    response.json = jest.fn();
    const request = {
      ip: '10.0.0.8',
      user: { id: 'user-1' },
      method: 'POST',
      path: '/api/v1/conversations/conversation-1/messages',
      requestId: 'req-limit-test',
    };
    const context = makeContext(request, response);

    expect(guard.canActivate(context)).toBe(true);
    expect(guard.canActivate(context)).toBe(true);
    let thrown: unknown;
    try {
      guard.canActivate(context);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(HttpException);
    const exception = thrown as HttpException;
    expect(exception.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(exception.getResponse()).toEqual({
      code: 'RATE_LIMITED',
      message: '请求过于频繁，请稍后重试',
    });
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '60');

    new ApiExceptionFilter().catch(exception, context);
    expect(response.status).toHaveBeenCalledWith(429);
    expect(response.json).toHaveBeenCalledWith({
      error: {
        code: 'RATE_LIMITED',
        message: '请求过于频繁，请稍后重试',
        requestId: 'req-limit-test',
      },
    });
  });

  it('passes through endpoints without a policy and isolates buckets by policy and identity', () => {
    const policies: RateLimitPolicies = {
      ...rateLimitPoliciesForEnv('test'),
      wechatLogin: { limit: 1, windowMs: 1_000 },
      reservationWrite: { limit: 1, windowMs: 1_000 },
    };
    const service = new RateLimitService(policies);
    expect(service.consume('wechatLogin', 'ip-a', 10_000).allowed).toBe(true);
    expect(service.consume('wechatLogin', 'ip-a', 10_100).allowed).toBe(false);
    expect(service.consume('wechatLogin', 'ip-b', 10_100).allowed).toBe(true);
    expect(service.consume('reservationWrite', 'user-1', 10_100).allowed).toBe(true);
    expect(service.consume('reservationWrite', 'user-1', 10_200).allowed).toBe(false);
    expect(service.consume('wechatLogin', 'ip-a', 11_000).allowed).toBe(true);

    const response = { setHeader: jest.fn() };
    const request = { ip: '10.0.0.8' };
    const guard = new RateLimitGuard(service, new Reflector());
    const handler = function unannotated(): void {};
    const context = {
      getHandler: () => handler,
      getClass: () => class Unannotated {},
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as unknown as ExecutionContext;
    expect(guard.canActivate(context)).toBe(true);
  });

  it('keeps test-environment ceilings high enough for existing e2e and reserves the M4 write policy', () => {
    const testPolicies = rateLimitPoliciesForEnv('test');
    for (const name of Object.keys(testPolicies) as RateLimitPolicyName[]) {
      expect(testPolicies[name].limit).toBeGreaterThanOrEqual(10_000);
      expect(testPolicies[name].windowMs).toBeGreaterThan(0);
    }
    expect(rateLimitPoliciesForEnv('development').reservationWrite.limit).toBeGreaterThan(0);
  });

  it('reserves the admin login policy and keeps test ceilings high for existing suites', () => {
    const development = rateLimitPoliciesForEnv('development');
    const test = rateLimitPoliciesForEnv('test');
    expect(development.adminLogin).toEqual({ limit: 30, windowMs: 60_000 });
    expect(test.adminLogin.limit).toBeGreaterThanOrEqual(10_000);
  });
});
