import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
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
  private dummyHashPromise?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  private dummyHash(): Promise<string> {
    this.dummyHashPromise ??= this.passwords.hash('shuxiang-admin-timing-guard-not-a-password');
    return this.dummyHashPromise;
  }

  async login(
    username: string,
    password: string,
    requestId?: string,
  ): Promise<{ admin: AdminPublicView; rawToken: string; ttlMinutes: number; expiresAt: Date }> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM admin_users WHERE username = ${username} FOR UPDATE
      `;
      if (!locked[0]) {
        await this.passwords.verify(await this.dummyHash(), password);
        return { kind: 'invalid' as const };
      }
      const admin = await tx.adminUser.findUniqueOrThrow({ where: { id: locked[0].id } });
      const valid = await this.passwords.verify(admin.passwordHash, password);
      if (admin.disabledAt) {
        return { kind: 'invalid' as const };
      }
      const now = new Date();
      if (admin.lockedUntil && admin.lockedUntil.getTime() > now.getTime()) {
        return { kind: 'locked' as const };
      }
      if (!valid) {
        const previousAttempts =
          admin.lockedUntil && admin.lockedUntil.getTime() <= now.getTime()
            ? 0
            : admin.failedLoginAttempts;
        const failedLoginAttempts = previousAttempts + 1;
        const lockedUntil =
          failedLoginAttempts >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null;
        await tx.adminUser.update({
          where: { id: admin.id },
          data: { failedLoginAttempts, lockedUntil },
        });
        return {
          kind: 'failed' as const,
          adminId: admin.id,
          failedLoginAttempts,
          locked: Boolean(lockedUntil),
        };
      }
      await tx.adminUser.update({
        where: { id: admin.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
      const ttlMinutes = this.config.get<number>('ADMIN_SESSION_TTL_MINUTES') ?? 120;
      const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);
      const rawToken = this.tokens.issue();
      await tx.adminSession.create({
        data: {
          adminUserId: admin.id,
          tokenHash: this.tokens.hash(rawToken),
          expiresAt,
        },
      });
      return { kind: 'ok' as const, admin, rawToken, ttlMinutes, expiresAt };
    });

    if (outcome.kind === 'locked') {
      throw new HttpException(
        { code: 'ADMIN_LOGIN_LOCKED', message: '登录失败次数过多，请稍后再试' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (outcome.kind === 'failed') {
      await this.audit.record({
        actorType: 'ADMIN',
        actorId: outcome.adminId,
        action: 'ADMIN_LOGIN_FAILED',
        targetType: 'ADMIN_USER',
        targetId: outcome.adminId,
        metadata: {
          failedLoginAttempts: outcome.failedLoginAttempts,
          locked: outcome.locked,
        },
        requestId,
      });
    }
    if (outcome.kind !== 'ok') {
      throw new UnauthorizedException({
        code: 'ADMIN_INVALID_CREDENTIALS',
        message: '管理员账号或密码错误',
      });
    }
    await this.audit.record({
      actorType: 'ADMIN',
      actorId: outcome.admin.id,
      action: 'ADMIN_LOGIN',
      targetType: 'ADMIN_USER',
      targetId: outcome.admin.id,
      requestId,
    });
    return {
      admin: toAdminPublicView(outcome.admin),
      rawToken: outcome.rawToken,
      ttlMinutes: outcome.ttlMinutes,
      expiresAt: outcome.expiresAt,
    };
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
