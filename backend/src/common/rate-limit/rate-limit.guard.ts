import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { RateLimitService } from './rate-limit.service';
import { RATE_LIMIT_POLICY_KEY, RateLimitPolicyName } from './rate-limit.types';

interface RateLimitedRequest extends Request {
  user?: { id?: string };
  adminUser?: { id?: string };
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly rateLimits: RateLimitService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const policy = this.reflector.getAllAndOverride<RateLimitPolicyName>(RATE_LIMIT_POLICY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!policy) {
      return true;
    }
    const request = context.switchToHttp().getRequest<RateLimitedRequest>();
    const identity = request.adminUser?.id
      ? `admin:${request.adminUser.id}`
      : request.user?.id ?? request.ip ?? request.socket?.remoteAddress ?? 'unknown';
    const decision = this.rateLimits.consume(policy, identity);
    if (decision.allowed) {
      return true;
    }
    const response = context.switchToHttp().getResponse<Response>();
    response.setHeader('Retry-After', String(decision.retryAfterSeconds));
    throw new HttpException(
      {
        code: 'RATE_LIMITED',
        message: '请求过于频繁，请稍后重试',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
