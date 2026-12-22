import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from '@prisma/client';
import {
  WECHAT_LOGIN_PROVIDER,
  WechatLoginProvider,
} from '../integrations/wechat/wechat-login.port';
import { PrismaService } from '../prisma/prisma.service';
import { PublicUser, toPublicUser } from './public-user';
import { TokenService } from './token.service';

export interface LoginResult {
  token: string;
  user: PublicUser;
  nextStep: 'verification' | 'home';
}

export interface AuthenticatedRequestUser {
  user: User;
  sessionToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(WECHAT_LOGIN_PROVIDER) private readonly wechat: WechatLoginProvider,
    private readonly tokens: TokenService,
    private readonly config: ConfigService,
  ) {}

  async loginWithWechat(code: string): Promise<LoginResult> {
    const identity = await this.wechat.exchangeCode(code);
    const user = await this.prisma.user.upsert({
      where: { openid: identity.openid },
      update: {},
      create: { openid: identity.openid, nickname: '书巷同学' },
    });
    const token = this.tokens.issue();
    const ttlHours = this.config.get<number>('SESSION_TTL_HOURS') ?? 168;
    await this.prisma.userSession.create({
      data: {
        userId: user.id,
        tokenHash: this.tokens.hash(token),
        expiresAt: new Date(Date.now() + ttlHours * 60 * 60 * 1000),
      },
    });
    return {
      token,
      user: toPublicUser(user),
      nextStep: user.campusVerificationStatus === 'VERIFIED' ? 'home' : 'verification',
    };
  }

  async authenticate(token: string): Promise<AuthenticatedRequestUser> {
    const session = await this.prisma.userSession.findUnique({
      where: { tokenHash: this.tokens.hash(token) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException({
        code: 'AUTH_INVALID_SESSION',
        message: '登录状态已失效，请重新登录',
      });
    }
    return { user: session.user, sessionToken: token };
  }

  async logout(token: string): Promise<void> {
    await this.prisma.userSession.updateMany({
      where: { tokenHash: this.tokens.hash(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

