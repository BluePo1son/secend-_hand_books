import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Put,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard, AuthenticatedRequest } from './auth.guard';
import { AuthService, LoginResult } from './auth.service';
import { WechatLoginDto } from './dto/wechat-login.dto';
import {
  ChangePasswordDto,
  PasswordLoginDto,
  RegisterAccountDto,
  StudentVerifyDto,
  UpdateMeDto,
} from './dto/account.dto';
import { PublicUser } from './public-user';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.types';
import { ActiveUserGuard } from '../common/guards/active-user.guard';
import { MAX_AVATAR_IMAGE_BYTES } from './avatar-images.service';
import { type UploadedImageFile } from '../common/image-upload.util';

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('auth/student-verify')
  @HttpCode(HttpStatus.OK)
  @RateLimit('studentVerify')
  @UseGuards(RateLimitGuard)
  verifyStudent(@Body() dto: StudentVerifyDto) {
    return this.auth.verifyStudent(dto.studentId).then((data) => ({ data }));
  }

  @Post('auth/register')
  @HttpCode(HttpStatus.CREATED)
  @RateLimit('studentRegister')
  @UseGuards(RateLimitGuard)
  register(@Body() dto: RegisterAccountDto) {
    return this.auth.register(dto).then((data) => ({ data }));
  }

  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  @RateLimit('studentLogin')
  @UseGuards(RateLimitGuard)
  loginWithPassword(@Body() dto: PasswordLoginDto) {
    return this.auth.loginWithPassword(dto.studentId, dto.password).then((data) => ({ data }));
  }

  /** @deprecated Development-only fixture adapter; the student client no longer calls it. */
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
  async me(@Req() request: AuthenticatedRequest): Promise<{ data: PublicUser }> {
    return { data: await this.auth.profileView(request.user) };
  }

  @Post('auth/change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard, ActiveUserGuard, RateLimitGuard)
  @RateLimit('passwordChange')
  async changePassword(
    @Req() request: AuthenticatedRequest,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    await this.auth.changePassword(request.user.id, request.sessionToken, dto);
  }

  @Put('me')
  @UseGuards(AuthGuard, ActiveUserGuard)
  async updateMe(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateMeDto,
  ): Promise<{ data: PublicUser }> {
    return { data: await this.auth.updateMe(request.user.id, dto) };
  }

  /** 上传自定义头像（multipart 字段名 file），成功后直接更新 avatarKey 并返回最新公开资料。 */
  @Post('me/avatar')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard, ActiveUserGuard, RateLimitGuard)
  @RateLimit('avatarUpload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_AVATAR_IMAGE_BYTES, files: 1 },
    }),
  )
  async uploadAvatar(
    @Req() request: AuthenticatedRequest,
    @UploadedFile() file?: UploadedImageFile,
  ): Promise<{ data: PublicUser }> {
    return { data: await this.auth.updateAvatar(request.user, file) };
  }
}
