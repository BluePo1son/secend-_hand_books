import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AdminUser } from '@prisma/client';
import { Request } from 'express';
import { ADMIN_SESSION_COOKIE, AdminAuthService } from './admin-auth.service';

export interface AdminRequest extends Request {
  adminUser?: AdminUser;
  adminSessionToken?: string;
  requestId?: string;
}

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(private readonly auth: AdminAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const cookies = (request.cookies ?? {}) as Record<string, string | undefined>;
    const token = cookies[ADMIN_SESSION_COOKIE];
    if (!token) {
      throw new UnauthorizedException({
        code: 'ADMIN_AUTH_REQUIRED',
        message: '请先登录运营后台',
      });
    }
    const authenticated = await this.auth.authenticate(token);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.header('x-requested-with') !== 'shuxiang-admin') {
      throw new ForbiddenException({
        code: 'ADMIN_CSRF_HEADER_REQUIRED',
        message: '缺少后台请求校验头',
      });
    }
    request.adminUser = authenticated.admin;
    request.adminSessionToken = authenticated.token;
    return true;
  }
}

