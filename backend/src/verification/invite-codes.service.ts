import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInviteCodeDto } from './dto/create-invite-code.dto';
import { generateInviteCode, hashInviteCode } from './invite-code.util';

@Injectable()
export class InviteCodesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateInviteCodeDto, adminId: string, requestId?: string) {
    const expiresAt = new Date(dto.expiresAt);
    if (expiresAt.getTime() <= Date.now()) {
      throw new UnprocessableEntityException({
        code: 'INVITE_EXPIRY_IN_PAST',
        message: '邀请码过期时间必须晚于当前时间',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      let rawCode = '';
      let created: Awaited<ReturnType<typeof tx.inviteCode.create>> | null = null;
      for (let attempt = 0; attempt < 3 && !created; attempt += 1) {
        rawCode = generateInviteCode();
        try {
          created = await tx.inviteCode.create({
            data: {
              codeHash: hashInviteCode(rawCode),
              batchLabel: dto.batchLabel,
              expiresAt,
              maxUses: dto.maxUses,
              createdByAdminId: adminId,
            },
          });
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
            throw error;
          }
        }
      }
      if (!created) {
        throw new Error('Unable to generate a unique invite code');
      }
      await this.audit.record(
        {
          actorType: 'ADMIN',
          actorId: adminId,
          action: 'INVITE_CODE_CREATED',
          targetType: 'INVITE_CODE',
          targetId: created.id,
          metadata: { batchLabel: created.batchLabel, maxUses: created.maxUses },
          requestId,
        },
        tx,
      );
      return {
        id: created.id,
        code: rawCode,
        batchLabel: created.batchLabel,
        expiresAt: created.expiresAt.toISOString(),
        maxUses: created.maxUses,
        usedCount: created.usedCount,
        enabled: created.enabled,
        createdAt: created.createdAt.toISOString(),
      };
    });
  }

  async list() {
    const rows = await this.prisma.inviteCode.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        batchLabel: row.batchLabel,
        expiresAt: row.expiresAt.toISOString(),
        maxUses: row.maxUses,
        usedCount: row.usedCount,
        enabled: row.enabled,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async setEnabled(id: string, enabled: boolean, adminId: string, requestId?: string) {
    const existing = await this.prisma.inviteCode.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException({ code: 'INVITE_CODE_NOT_FOUND', message: '邀请码不存在' });
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.inviteCode.update({ where: { id }, data: { enabled } });
      await this.audit.record(
        {
          actorType: 'ADMIN',
          actorId: adminId,
          action: 'INVITE_CODE_UPDATED',
          targetType: 'INVITE_CODE',
          targetId: id,
          metadata: { enabled },
          requestId,
        },
        tx,
      );
      return {
        id: updated.id,
        batchLabel: updated.batchLabel,
        expiresAt: updated.expiresAt.toISOString(),
        maxUses: updated.maxUses,
        usedCount: updated.usedCount,
        enabled: updated.enabled,
        createdAt: updated.createdAt.toISOString(),
      };
    });
  }
}

