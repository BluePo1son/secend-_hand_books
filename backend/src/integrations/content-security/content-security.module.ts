import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CONTENT_SECURITY_PROVIDER } from './content-security.port';
import { FakeContentSecurityProvider } from './fake-content-security.provider';

@Global()
@Module({
  providers: [
    {
      provide: CONTENT_SECURITY_PROVIDER,
      inject: [ConfigService],
      useFactory: () => {
        // M2 only ships the fake provider; env validation rejects fake in production.
        return new FakeContentSecurityProvider();
      },
    },
  ],
  exports: [CONTENT_SECURITY_PROVIDER],
})
export class ContentSecurityModule {}

