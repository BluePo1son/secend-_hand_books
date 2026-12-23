import { Global, Module } from '@nestjs/common';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimitService } from './rate-limit.service';
import {
  DEFAULT_RATE_LIMIT_OPTIONS,
  RATE_LIMIT_OPTIONS,
  RATE_LIMIT_POLICIES,
  rateLimitPoliciesForEnv,
} from './rate-limit.types';

@Global()
@Module({
  providers: [
    {
      provide: RATE_LIMIT_POLICIES,
      useFactory: () => rateLimitPoliciesForEnv(process.env.NODE_ENV),
    },
    {
      provide: RATE_LIMIT_OPTIONS,
      useValue: DEFAULT_RATE_LIMIT_OPTIONS,
    },
    RateLimitService,
    RateLimitGuard,
  ],
  exports: [RateLimitService, RateLimitGuard, RATE_LIMIT_POLICIES, RATE_LIMIT_OPTIONS],
})
export class RateLimitModule {}
