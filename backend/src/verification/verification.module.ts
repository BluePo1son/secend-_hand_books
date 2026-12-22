import { Module } from '@nestjs/common';
import { AdminInviteController } from './admin-invite.controller';
import { AdminVerificationController } from './admin-verification.controller';
import { InviteCodesService } from './invite-codes.service';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';

@Module({
  controllers: [
    VerificationController,
    AdminVerificationController,
    AdminInviteController,
  ],
  providers: [VerificationService, InviteCodesService],
})
export class VerificationModule {}

