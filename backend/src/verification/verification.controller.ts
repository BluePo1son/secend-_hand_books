import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, AuthenticatedRequest } from '../auth/auth.guard';
import { RedeemInviteCodeDto } from './dto/redeem-invite-code.dto';
import { SubmitVerificationDto } from './dto/submit-verification.dto';
import { VerificationService, VerificationStatusView } from './verification.service';

@Controller('verification')
@UseGuards(AuthGuard)
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Get('status')
  async status(@Req() request: AuthenticatedRequest): Promise<{ data: VerificationStatusView }> {
    return { data: await this.verification.getStatus(request.user.id) };
  }

  @Post('submissions')
  @HttpCode(HttpStatus.OK)
  async submit(
    @Req() request: AuthenticatedRequest,
    @Body() dto: SubmitVerificationDto,
  ) {
    return { data: await this.verification.submit(request.user.id, dto.statement) };
  }

  @Post('invite-codes/redeem')
  @HttpCode(HttpStatus.OK)
  async redeem(@Req() request: AuthenticatedRequest, @Body() dto: RedeemInviteCodeDto) {
    return { data: await this.verification.redeemInvite(request.user.id, dto.code) };
  }
}

