import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdminAuthModule } from './admin-auth/admin-auth.module';
import { AdminQueryModule } from './admin-query/admin-query.module';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { CatalogConfigModule } from './catalog-config/catalog-config.module';
import { parseEnv } from './config/env';
import { ConversationsModule } from './conversations/conversations.module';
import { HealthModule } from './health/health.module';
import { ContentSecurityModule } from './integrations/content-security/content-security.module';
import { ListingsModule } from './listings/listings.module';
import { PrismaModule } from './prisma/prisma.module';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { ReservationsModule } from './reservations/reservations.module';
import { GovernanceModule } from './governance/governance.module';
import { VerificationModule } from './verification/verification.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env.local', '.env'],
      validate: (raw: Record<string, unknown>) => parseEnv(raw),
    }),
    PrismaModule,
    AuditModule,
    RateLimitModule,
    ContentSecurityModule,
    HealthModule,
    AuthModule,
    AdminAuthModule,
    VerificationModule,
    ListingsModule,
    ConversationsModule,
    CatalogConfigModule,
    ReservationsModule,
    GovernanceModule,
    AdminQueryModule,
  ],
})
export class AppModule {}
