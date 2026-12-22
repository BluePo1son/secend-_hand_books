import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminRole, AdminUser } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { TokenService } from '../auth/token.service';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from './password.service';

export const ADMIN_SESSION_COOKIE = 'shuxiang_admin_session';

export interface AdminPublicView {
  id: string;
  username: string;
  role: AdminRole;
}

export function toAdminPublicView(admin: AdminUser): AdminPublicView {
  return { id: admin.id, username: admin.username, role: admin.role };
}

@Injectable()
export class AdminAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async login(
    username: string,
    password: string,
    requestId?: string,
  ): Promise<{ admin: AdminPublicView; rawToken: string; ttlMinutes: number; expiresAt: Date }> {
    const admin = await this.prisma.adminUser.findUnique({ where: { username } });
    const valid = admin && !admin.disabledAt ? await this.passwords.verify(admin.passwordHash, password) : false;
    if (!admin || !valid) {
      throw new UnauthorizedException({
        code: 'ADMIN_INVALID_CREDENTIALS',
        message: '管理员账号或密码错误',
      });
    }
    const ttlMinutes = this.config.get<number>('ADMIN_SESSION_TTL_MINUTES') ?? 120;
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
    const rawToken = this.tokens.issue();
    await this.prisma.adminSession.create({
      data: {
        adminUserId: admin.id,
        tokenHash: this.tokens.hash(rawToken),
        expiresAt,
      },
    });
    await this.audit.record({
      actorType: 'ADMIN',
      actorId: admin.id,
      action: 'ADMIN_LOGIN',
      targetType: 'ADMIN_USER',
      targetId: admin.id,
      requestId,
    });
    return { admin: toAdminPublicView(admin), rawToken, ttlMinutes, expiresAt };
  }

  async authenticate(rawToken: string): Promise<{ admin: AdminUser; token: string }> {
    const session = await this.prisma.adminSession.findUnique({
      where: { tokenHash: this.tokens.hash(rawToken) },
      include: { adminUser: true },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= Date.now() ||
      session.adminUser.disabledAt
    ) {
      throw new UnauthorizedException({
        code: 'ADMIN_AUTH_INVALID_SESSION',
        message: '管理员登录状态已失效，请重新登录',
      });
    }
    await this.prisma.adminSession.update({
      where: { id: session.id },
      data: { lastUsedAt: new Date() },
    });
    return { admin: session.adminUser, token: rawToken };
  }

  async logout(rawToken: string, adminId: string, requestId?: string): Promise<void> {
    await this.prisma.adminSession.updateMany({
      where: { tokenHash: this.tokens.hash(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      actorType: 'ADMIN',
      actorId: adminId,
      action: 'ADMIN_LOGOUT',
      targetType: 'ADMIN_USER',
      targetId: adminId,
      requestId,
    });
  }
}

