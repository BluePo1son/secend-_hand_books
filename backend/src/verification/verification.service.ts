import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CampusVerificationStatus,
  Prisma,
  VerificationMethod,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CampusVerifierDriver } from '../config/env';
import {
  CONTENT_SECURITY_PROVIDER,
  ContentSecurityProvider,
} from '../integrations/content-security/content-security.port';
import { PrismaService } from '../prisma/prisma.service';
import { decodePageCursor, encodePageCursor } from '../admin-query/admin-query.util';
import { ListVerificationsDto } from './dto/list-verifications.dto';
import { hashInviteCode } from './invite-code.util';

export interface VerificationStatusView {
  status: CampusVerificationStatus;
  driver: CampusVerifierDriver;
  latest: {
    id: string;
    method: VerificationMethod;
    status: CampusVerificationStatus;
    decisionReason: string | null;
    submittedAt: string;
    reviewedAt: string | null;
  } | null;
}

@Injectable()
export class VerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Inject(CONTENT_SECURITY_PROVIDER) private readonly contentSecurity: ContentSecurityProvider,
  ) {}

  private driver(): CampusVerifierDriver {
    return (this.config.get<string>('CAMPUS_VERIFIER_DRIVER') ?? 'fake') as CampusVerifierDriver;
  }

  async getStatus(userId: string): Promise<VerificationStatusView> {
    const [user, latest] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.prisma.campusVerification.findFirst({
        where: { userId },
        orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
      }),
    ]);
    return {
      status: user.campusVerificationStatus,
      driver: this.driver(),
      latest: latest
        ? {
            id: latest.id,
            method: latest.method,
            status: latest.status,
            decisionReason: latest.decisionReason,
            submittedAt: latest.submittedAt.toISOString(),
            reviewedAt: latest.reviewedAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  async submit(
    userId: string,
    statement?: string,
  ): Promise<{ status: CampusVerificationStatus; method: VerificationMethod; verificationId: string }> {
    const driver = this.driver();
    if (driver === 'invite') {
      throw new ConflictException({
        code: 'VERIFICATION_METHOD_NOT_AVAILABLE',
        message: '当前仅支持邀请码认证',
      });
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.status === 'BANNED') {
      throw new ForbiddenException({ code: 'ACCOUNT_BANNED', message: '账号已被封禁' });
    }
    if (user.campusVerificationStatus === 'VERIFIED') {
      throw new ConflictException({ code: 'ALREADY_VERIFIED', message: '已完成校内认证' });
    }

    if (driver === 'fake') {
      return this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        const current = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        if (current.campusVerificationStatus === 'VERIFIED') {
          throw new ConflictException({ code: 'ALREADY_VERIFIED', message: '已完成校内认证' });
        }
        const now = new Date();
        const verification = await tx.campusVerification.create({
          data: {
            userId,
            method: 'FAKE',
            status: 'VERIFIED',
            reviewedAt: now,
          },
        });
        await tx.user.update({
          where: { id: userId },
          data: { campusVerificationStatus: 'VERIFIED', verifiedAt: now },
        });
        return { status: 'VERIFIED' as const, method: 'FAKE' as const, verificationId: verification.id };
      });
    }

    if (user.campusVerificationStatus === 'PENDING') {
      throw new ConflictException({
        code: 'VERIFICATION_ALREADY_PENDING',
        message: '已有认证申请正在审核',
      });
    }
    if (!statement) {
      throw new UnprocessableEntityException({
        code: 'VERIFICATION_STATEMENT_REQUIRED',
        message: '请填写认证说明（5–500 字）',
      });
    }
    await this.contentSecurity.checkText({
      scene: 'verification_statement',
      openid: user.openid,
      text: statement,
    });
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (current.campusVerificationStatus === 'VERIFIED') {
        throw new ConflictException({ code: 'ALREADY_VERIFIED', message: '已完成校内认证' });
      }
      if (current.campusVerificationStatus === 'PENDING') {
        throw new ConflictException({
          code: 'VERIFICATION_ALREADY_PENDING',
          message: '已有认证申请正在审核',
        });
      }
      const verification = await tx.campusVerification.create({
        data: {
          userId,
          method: 'MANUAL',
          status: 'PENDING',
          statement,
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: { campusVerificationStatus: 'PENDING' },
      });
      return { status: 'PENDING' as const, method: 'MANUAL' as const, verificationId: verification.id };
    });
  }

  async redeemInvite(userId: string, rawCode: string): Promise<{ status: 'VERIFIED'; method: 'INVITE' }> {
    if (this.driver() !== 'invite') {
      throw new ConflictException({
        code: 'VERIFICATION_METHOD_NOT_AVAILABLE',
        message: '当前未启用邀请码认证',
      });
    }
    const codeHash = hashInviteCode(rawCode);
    return this.prisma.$transaction(async (tx) => {
      const codes = await tx.$queryRaw<
        Array<{ id: string; enabled: boolean; expiresAt: Date; maxUses: number; usedCount: number }>
      >`
        SELECT id, enabled, expires_at AS "expiresAt", max_uses AS "maxUses", used_count AS "usedCount"
        FROM invite_codes
        WHERE code_hash = ${codeHash}::bpchar
        FOR UPDATE
      `;
      const code = codes[0];
      if (!code || !code.enabled) {
        throw new BadRequestException({ code: 'INVITE_CODE_INVALID', message: '邀请码无效' });
      }
      if (code.expiresAt.getTime() <= Date.now()) {
        throw new BadRequestException({ code: 'INVITE_CODE_EXPIRED', message: '邀请码已过期' });
      }
      if (code.usedCount >= code.maxUses) {
        throw new ConflictException({ code: 'INVITE_CODE_EXHAUSTED', message: '邀请码使用次数已用尽' });
      }
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (user.status === 'BANNED') {
        throw new ForbiddenException({ code: 'ACCOUNT_BANNED', message: '账号已被封禁' });
      }
      if (user.campusVerificationStatus === 'VERIFIED') {
        throw new ConflictException({ code: 'ALREADY_VERIFIED', message: '已完成校内认证' });
      }
      if (user.campusVerificationStatus === 'PENDING') {
        throw new ConflictException({
          code: 'VERIFICATION_ALREADY_PENDING',
          message: '已有认证申请正在审核',
        });
      }
      const now = new Date();
      await tx.inviteRedemption.create({ data: { inviteCodeId: code.id, userId } });
      await tx.inviteCode.update({
        where: { id: code.id },
        data: { usedCount: { increment: 1 } },
      });
      await tx.campusVerification.create({
        data: {
          userId,
          method: 'INVITE',
          status: 'VERIFIED',
          providerRefHash: codeHash,
          reviewedAt: now,
        },
      });
      await tx.user.update({
        where: { id: userId },
        data: { campusVerificationStatus: 'VERIFIED', verifiedAt: now },
      });
      return { status: 'VERIFIED' as const, method: 'INVITE' as const };
    });
  }

  async listForAdmin(query: ListVerificationsDto) {
    const limit = query.limit ?? 20;
    const cursor = decodePageCursor(query.cursor);
    const statusWhere: Prisma.CampusVerificationWhereInput = query.status
      ? { status: query.status }
      : {};
    const where: Prisma.CampusVerificationWhereInput = cursor
      ? {
          AND: [
            statusWhere,
            {
              OR: [
                { submittedAt: { gt: cursor.at } },
                { submittedAt: cursor.at, id: { gt: cursor.id } },
              ],
            },
          ],
        }
      : statusWhere;
    const [rows, total] = await Promise.all([
      this.prisma.campusVerification.findMany({
        where,
        orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
        include: {
          user: { select: { id: true, nickname: true, campusVerificationStatus: true, status: true } },
        },
      }),
      this.prisma.campusVerification.count({ where: statusWhere }),
    ]);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.id,
        userId: row.userId,
        method: row.method,
        status: row.status,
        statement: row.statement,
        decisionReason: row.decisionReason,
        submittedAt: row.submittedAt.toISOString(),
        reviewedAt: row.reviewedAt?.toISOString() ?? null,
        reviewedByAdminId: row.reviewedByAdminId,
        user: row.user,
      })),
      nextCursor: hasMore && last ? encodePageCursor(last.submittedAt, last.id) : null,
      total,
    };
  }

  async approve(
    verificationId: string,
    adminId: string,
    requestId?: string,
  ): Promise<{ id: string; status: CampusVerificationStatus; decisionReason: string | null }> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lockPending(tx, verificationId);
      const now = new Date();
      const updated = await tx.campusVerification.update({
        where: { id: row.id },
        data: {
          status: 'VERIFIED',
          reviewedByAdminId: adminId,
          reviewedAt: now,
          decisionReason: null,
        },
      });
      await tx.user.update({
        where: { id: row.userId },
        data: { campusVerificationStatus: 'VERIFIED', verifiedAt: now },
      });
      await this.audit.record(
        {
          actorType: 'ADMIN',
          actorId: adminId,
          action: 'VERIFICATION_APPROVED',
          targetType: 'CAMPUS_VERIFICATION',
          targetId: row.id,
          metadata: { userId: row.userId },
          requestId,
        },
        tx,
      );
      return {
        id: updated.id,
        status: updated.status,
        decisionReason: updated.decisionReason,
      };
    });
  }

  async reject(
    verificationId: string,
    adminId: string,
    reason: string | undefined,
    requestId?: string,
  ): Promise<{ id: string; status: CampusVerificationStatus; decisionReason: string | null }> {
    if (!reason?.trim()) {
      throw new UnprocessableEntityException({
        code: 'REJECTION_REASON_REQUIRED',
        message: '驳回认证申请时必须填写原因',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lockPending(tx, verificationId);
      const now = new Date();
      const updated = await tx.campusVerification.update({
        where: { id: row.id },
        data: {
          status: 'REJECTED',
          reviewedByAdminId: adminId,
          reviewedAt: now,
          decisionReason: reason.trim(),
        },
      });
      await tx.user.update({
        where: { id: row.userId },
        data: { campusVerificationStatus: 'REJECTED', verifiedAt: null },
      });
      await this.audit.record(
        {
          actorType: 'ADMIN',
          actorId: adminId,
          action: 'VERIFICATION_REJECTED',
          targetType: 'CAMPUS_VERIFICATION',
          targetId: row.id,
          metadata: { userId: row.userId },
          requestId,
        },
        tx,
      );
      return {
        id: updated.id,
        status: updated.status,
        decisionReason: updated.decisionReason,
      };
    });
  }

  private async lockPending(tx: Prisma.TransactionClient, verificationId: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM campus_verifications WHERE id = ${verificationId}::uuid FOR UPDATE
    `;
    if (!rows[0]) {
      throw new NotFoundException({ code: 'VERIFICATION_NOT_FOUND', message: '认证申请不存在' });
    }
    const row = await tx.campusVerification.findUniqueOrThrow({ where: { id: verificationId } });
    if (row.status !== 'PENDING') {
      throw new ConflictException({
        code: 'INVALID_VERIFICATION_STATE',
        message: '该认证申请已处理',
      });
    }
    return row;
  }
}
