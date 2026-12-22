import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AuthenticatedRequest } from '../../auth/auth.guard';

@Injectable()
export class VerifiedGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (request.user?.campusVerificationStatus !== 'VERIFIED') {
      throw new ForbiddenException({
        code: 'VERIFICATION_REQUIRED',
        message: '请先完成校内认证',
      });
    }
    return true;
  }
}

