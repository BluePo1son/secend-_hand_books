import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticatedRequest } from '../../auth/auth.guard';

@Injectable()
export class ActiveUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.user?.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACCOUNT_BANNED',
        message: '账号已被封禁，仅可只读浏览',
      });
    }
    return true;
  }
}

