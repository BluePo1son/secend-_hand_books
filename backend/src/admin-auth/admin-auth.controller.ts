import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CookieOptions, Response } from 'express';
import { AdminAuthGuard, AdminRequest } from './admin-auth.guard';
import {
  ADMIN_SESSION_COOKIE,
  AdminAuthService,
  AdminPublicView,
  toAdminPublicView,
} from './admin-auth.service';
import { AdminLoginDto } from './dto/admin-login.dto';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.types';

@Controller('admin/auth')
export class AdminAuthController {
  constructor(
    private readonly auth: AdminAuthService,
    private readonly config: ConfigService,
  ) {}

  private cookieOptions(maxAgeMs?: number): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get<string>('NODE_ENV') === 'production',
      sameSite: 'strict',
      path: '/api/v1/admin',
      ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit('adminLogin')
  async login(
    @Body() dto: AdminLoginDto,
    @Req() request: AdminRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ data: { admin: AdminPublicView; expiresAt: string } }> {
    if (request.header('x-requested-with') !== 'shuxiang-admin') {
      throw new ForbiddenException({
        code: 'ADMIN_CSRF_HEADER_REQUIRED',
        message: '缺少后台请求校验头',
      });
    }
    const result = await this.auth.login(dto.username, dto.password, request.requestId);
    response.cookie(ADMIN_SESSION_COOKIE, result.rawToken, this.cookieOptions(result.ttlMinutes * 60 * 1000));
    return { data: { admin: result.admin, expiresAt: result.expiresAt.toISOString() } };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AdminAuthGuard)
  async logout(@Req() request: AdminRequest, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.auth.logout(request.adminSessionToken!, request.adminUser!.id, request.requestId);
    response.clearCookie(ADMIN_SESSION_COOKIE, this.cookieOptions());
  }

  @Get('me')
  @UseGuards(AdminAuthGuard)
  me(@Req() request: AdminRequest): { data: AdminPublicView } {
    return { data: toAdminPublicView(request.adminUser!) };
  }
}
