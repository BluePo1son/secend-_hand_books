import { Global, Module } from '@nestjs/common';
import { TokenService } from '../auth/token.service';
import { AdminAuthController } from './admin-auth.controller';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminAuthService } from './admin-auth.service';
import { PasswordService } from './password.service';
import { RolesGuard } from './roles.guard';

@Global()
@Module({
  controllers: [AdminAuthController],
  providers: [AdminAuthService, AdminAuthGuard, RolesGuard, PasswordService, TokenService],
  exports: [AdminAuthService, AdminAuthGuard, RolesGuard, PasswordService, TokenService],
})
export class AdminAuthModule {}

