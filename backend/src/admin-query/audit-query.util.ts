import { Prisma } from '@prisma/client';
import { escapeLikePattern } from '../listings/title-search';
import { dayRange } from './admin-query.util';

export interface AuditFilterInput {
  targetType?: string;
  actorType?: string;
  actorId?: string;
  action?: string;
  keyword?: string;
  from?: string;
  to?: string;
}

export interface AuditRow {
  id: bigint;
  actor_type: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata_text: string | null;
  request_id: string | null;
  created_at: Date;
}

/** Builds the shared WHERE clause for audit list and export (parameterized, pure text matching). */
export function buildAuditWhere(
  filters: AuditFilterInput,
  options: { beforeId?: bigint | null } = {},
): Prisma.Sql {
  const conditions: Prisma.Sql[] = [];
  if (filters.targetType) {
    conditions.push(Prisma.sql`target_type = ${filters.targetType}`);
  }
  if (filters.actorType) {
    conditions.push(Prisma.sql`actor_type = ${filters.actorType}`);
  }
  if (filters.actorId) {
    conditions.push(Prisma.sql`actor_id = ${filters.actorId}::uuid`);
  }
  if (filters.action) {
    conditions.push(Prisma.sql`action = ${filters.action}`);
  }
  const range = dayRange(filters.from, filters.to);
  if (range?.gte) {
    conditions.push(Prisma.sql`created_at >= ${range.gte}`);
  }
  if (range?.lt) {
    conditions.push(Prisma.sql`created_at < ${range.lt}`);
  }
  if (filters.keyword) {
    const pattern = `%${escapeLikePattern(filters.keyword)}%`;
    conditions.push(
      Prisma.sql`(target_id ILIKE ${pattern} OR action ILIKE ${pattern} OR request_id ILIKE ${pattern} OR metadata::text ILIKE ${pattern})`,
    );
  }
  if (options.beforeId !== undefined && options.beforeId !== null) {
    conditions.push(Prisma.sql`id < ${options.beforeId}`);
  }
  return conditions.length > 0 ? Prisma.sql`${Prisma.join(conditions, ' AND ')}` : Prisma.sql`TRUE`;
}

export function parseAuditMetadata(metadataText: string | null): unknown {
  if (!metadataText) {
    return null;
  }
  try {
    return JSON.parse(metadataText) as unknown;
  } catch {
    return null;
  }
}
