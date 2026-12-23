import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { AuthService, LoginResult } from './auth.service';
import { WechatLoginDto } from './dto/wechat-login.dto';
import { PublicUser, toPublicUser } from './public-user';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.types';

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('auth/wechat-login')
  @HttpCode(HttpStatus.OK)
  @RateLimit('wechatLogin')
  @UseGuards(RateLimitGuard)
  login(@Body() dto: WechatLoginDto): Promise<{ data: LoginResult }> {
    return this.auth.loginWithWechat(dto.code).then((data) => ({ data }));
  }

  @Post('auth/logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  async logout(@Req() request: AuthenticatedRequest): Promise<void> {
    await this.auth.logout(request.sessionToken);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@Req() request: AuthenticatedRequest): { data: PublicUser } {
    return { data: toPublicUser(request.user) };
  }
}
