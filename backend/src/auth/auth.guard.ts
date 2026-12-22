import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthService, AuthenticatedRequestUser } from './auth.service';

export type AuthenticatedRequest = Request & AuthenticatedRequestUser;

function missingAuthorization(): UnauthorizedException {
  return new UnauthorizedException({ code: 'AUTH_REQUIRED', message: '请先登录' });
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw missingAuthorization();
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw missingAuthorization();
    }
    const authenticated = await this.auth.authenticate(token);
    request.user = authenticated.user;
    request.sessionToken = authenticated.sessionToken;
    return true;
  }
}

