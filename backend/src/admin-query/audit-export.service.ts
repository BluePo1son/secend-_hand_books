import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { AdminUser, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditRow, buildAuditWhere } from './audit-query.util';
import { AuditExportQueryDto } from './dto/admin-query.dto';
import { csvCell, MAX_EXPORT_ROWS, resolveExportRange } from './admin-query.util';

const CSV_HEADER = [
  'id',
  'createdAt',
  'actorType',
  'actorId',
  'action',
  'targetType',
  'targetId',
  'requestId',
  'metadata',
];

export function buildAuditCsv(rows: AuditRow[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.id.toString(),
        row.created_at.toISOString(),
        row.actor_type,
        row.actor_id ?? '',
        row.action,
        row.target_type,
        row.target_id ?? '',
        row.request_id ?? '',
        row.metadata_text ?? '',
      ]
        .map((value) => csvCell(value))
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

@Injectable()
export class AuditExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async export(
    query: AuditExportQueryDto,
    admin: AdminUser,
    requestId?: string,
  ): Promise<{ csv: string; from: string; to: string }> {
    const range = resolveExportRange(query.from, query.to);
    const where = buildAuditWhere(query);

    const countRows = await this.prisma.$queryRaw<Array<{ count: number }>>(
      Prisma.sql`SELECT COUNT(*)::int AS count FROM audit_logs WHERE ${where}`,
    );
    const rowCount = Number(countRows[0]?.count ?? 0);
    if (rowCount > MAX_EXPORT_ROWS) {
      throw new UnprocessableEntityException({
        code: 'EXPORT_ROW_LIMIT_EXCEEDED',
        message: `导出结果超过 ${MAX_EXPORT_ROWS} 行，请缩小筛选范围`,
        details: { limit: MAX_EXPORT_ROWS },
      });
    }

    const rows = await this.prisma.$queryRaw<AuditRow[]>(Prisma.sql`
      SELECT id, actor_type, actor_id, action, target_type, target_id,
             metadata::text AS metadata_text, request_id, created_at
      FROM audit_logs
      WHERE ${where}
      ORDER BY id DESC
    `);

    const filters: Record<string, string> = {};
    if (query.targetType) filters.targetType = query.targetType;
    if (query.actorType) filters.actorType = query.actorType;
    if (query.actorId) filters.actorId = query.actorId;
    if (query.action) filters.action = query.action;
    if (query.keyword) filters.keyword = query.keyword;

    await this.audit.record({
      actorType: 'ADMIN',
      actorId: admin.id,
      action: 'AUDIT_LOG_EXPORTED',
      targetType: 'AUDIT_LOG',
      targetId: null,
      metadata: { from: range.from, to: range.to, filters, rowCount },
      requestId,
    });

    return { csv: buildAuditCsv(rows), from: range.from, to: range.to };
  }
}
