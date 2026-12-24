import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { decodePageCursor, encodePageCursor } from '../admin-query/admin-query.util';
import { CreateInviteCodeDto } from './dto/create-invite-code.dto';
import { ListInviteCodesDto } from './dto/list-invite-codes.dto';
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
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const rawCode = generateInviteCode();
      try {
        return await this.prisma.$transaction(async (tx) => {
          const created = await tx.inviteCode.create({
            data: {
              codeHash: hashInviteCode(rawCode),
              batchLabel: dto.batchLabel,
              expiresAt,
              maxUses: dto.maxUses,
              createdByAdminId: adminId,
            },
          });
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
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          continue;
        }
        throw error;
      }
    }
    throw new Error('Unable to generate a unique invite code');
  }

  async list(query: ListInviteCodesDto = {}) {
    const limit = query.limit ?? 20;
    const cursor = decodePageCursor(query.cursor);
    const where: Prisma.InviteCodeWhereInput = cursor
      ? {
          OR: [
            { createdAt: { lt: cursor.at } },
            { createdAt: cursor.at, id: { lt: cursor.id } },
          ],
        }
      : {};
    const [rows, total] = await Promise.all([
      this.prisma.inviteCode.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      this.prisma.inviteCode.count(),
    ]);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.id,
        batchLabel: row.batchLabel,
        expiresAt: row.expiresAt.toISOString(),
        maxUses: row.maxUses,
        usedCount: row.usedCount,
        enabled: row.enabled,
        createdAt: row.createdAt.toISOString(),
      })),
      nextCursor: hasMore && last ? encodePageCursor(last.createdAt, last.id) : null,
      total,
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
