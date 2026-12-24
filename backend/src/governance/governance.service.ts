import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable,
  NotFoundException, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AdminRole, AdminUser, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuditRow, buildAuditWhere, parseAuditMetadata } from '../admin-query/audit-query.util';
import { CONTENT_SECURITY_PROVIDER, ContentSecurityProvider } from '../integrations/content-security/content-security.port';
import { coverPlaceholderFor } from '../listings/listing-cover';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminAppealQueryDto, AdminCaseQueryDto, AdminReportQueryDto, AuditQueryDto,
  CreateAppealDto, CreateReportDto, CursorQueryDto, DecideAppealDto,
  EnforcementFieldsDto, ResolveReportDto,
} from './dto/governance.dto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROVIDER_TIMEOUT_MS = 10_000;
async function withProviderTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('CONTENT_PROVIDER_TIMEOUT')), PROVIDER_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');
}
function chars(value: string): number { return Array.from(value).length; }
function trim(value: unknown): string { return typeof value === 'string' ? value.trim() : ''; }
function conflict(code: string, message: string, details?: Record<string, unknown>): never {
  throw new ConflictException({ code, message, ...(details ? { details } : {}) });
}

@Injectable()
export class GovernanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Inject(CONTENT_SECURITY_PROVIDER) private readonly contentSecurity: ContentSecurityProvider,
  ) {}

  private async dbNow(tx: Prisma.TransactionClient): Promise<Date> {
    const rows = await tx.$queryRaw<Array<{ now: Date }>>`
      SELECT date_trunc('milliseconds', clock_timestamp()) AS now
    `;
    return rows[0].now;
  }

  private ttlHours(): number {
    return this.config.get<number>('IDEMPOTENCY_TTL_HOURS') ?? 24;
  }

  private async idempotencyReplay(
    tx: Prisma.TransactionClient,
    adminId: string,
    scope: string,
    key: string,
    requestHash: string,
    now: Date,
  ): Promise<unknown | null> {
    const existing = await tx.idempotencyRecord.findUnique({
      where: { userId_scope_key: { userId: adminId, scope, key } },
    });
    if (!existing) return null;
    if (existing.expiresAt.getTime() <= now.getTime()) {
      await tx.idempotencyRecord.deleteMany({ where: { id: existing.id, expiresAt: { lte: now } } });
      return null;
    }
    if (existing.requestHash !== requestHash) {
      conflict('IDEMPOTENCY_KEY_CONFLICT', '相同幂等键不能用于不同的后台请求');
    }
    return existing.responseJson;
  }

  private requireIdempotencyKey(key?: string): string {
    if (!key) throw new BadRequestException({ code: 'IDEMPOTENCY_KEY_REQUIRED', message: '必须提供 Idempotency-Key 请求头' });
    if (!UUID_RE.test(key)) throw new BadRequestException({ code: 'INVALID_IDEMPOTENCY_KEY', message: 'Idempotency-Key 必须是 UUID' });
    return key;
  }

  private validateEvidence(value: string[] | undefined, required = false): string[] {
    if (value === undefined) {
      if (required) throw new UnprocessableEntityException({ code: 'EVIDENCE_REFS_INVALID', message: '证据引用格式不合法' });
      return [];
    }
    if (!Array.isArray(value) || value.length > 10 || value.some((item) => typeof item !== 'string' || chars(item.trim()) < 1 || chars(item.trim()) > 500)) {
      throw new UnprocessableEntityException({ code: 'EVIDENCE_REFS_INVALID', message: 'evidenceRefs 最多 10 条，每条 1–500 字' });
    }
    return value.map((item) => item.trim());
  }

  private validateEnforcementFields(dto: EnforcementFieldsDto): { reasonCode: EnforcementFieldsDto['reasonCode']; reasonDetail: string; ruleBasis: string; evidenceRefs: string[] } {
    const reasonDetail = trim(dto.reasonDetail);
    const ruleBasis = trim(dto.ruleBasis);
    if (chars(reasonDetail) < 1 || chars(reasonDetail) > 1000 || chars(ruleBasis) < 1 || chars(ruleBasis) > 500) {
      throw new UnprocessableEntityException({ code: 'ENFORCEMENT_FIELDS_INVALID', message: '原因说明 1–1000 字、规则依据 1–500 字必填' });
    }
    return { reasonCode: dto.reasonCode, reasonDetail, ruleBasis, evidenceRefs: this.validateEvidence(dto.evidenceRefs) };
  }

  private reportView(report: Prisma.ReportGetPayload<Record<string, never>>) {
    return {
      id: report.id, targetType: report.targetType, targetId: report.targetId,
      reasonCode: report.reasonCode, detail: report.detail, status: report.status,
      scanStatus: report.scanStatus, resolutionNote: report.resolutionNote,
      createdAt: report.createdAt.toISOString(), handledAt: report.handledAt?.toISOString() ?? null,
    };
  }

  async createReport(actor: { id: string; openid: string }, dto: CreateReportDto, rawKey?: string, requestId?: string) {
    const key = this.requireIdempotencyKey(rawKey);
    const detail = trim(dto.detail ?? '');
    if (chars(detail) > 500) throw new UnprocessableEntityException({ code: 'REPORT_DETAIL_TOO_LONG', message: '举报说明不能超过 500 字' });
    let targetId = trim(dto.targetId);
    if (dto.targetType === 'LISTING' || dto.targetType === 'USER') targetId = targetId.toLowerCase();
    if (dto.targetType === 'MESSAGE' && /^\d{1,19}$/.test(targetId)) targetId = BigInt(targetId).toString();
    const requestHash = hash({ targetType: dto.targetType, targetId, reasonCode: dto.reasonCode, detail });
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${actor.id}:report.create:${key}`}))`;
      const now = await this.dbNow(tx);
      const replay = await this.idempotencyReplay(tx, actor.id, 'report.create', key, requestHash, now);
      if (replay) return replay as { data: ReturnType<GovernanceService['reportView']> };
      if (dto.targetType === 'LISTING') {
        if (!UUID_RE.test(targetId)) throw new NotFoundException({ code: 'REPORT_TARGET_NOT_FOUND', message: '举报目标不存在' });
        if (!(await tx.listing.findUnique({ where: { id: targetId }, select: { id: true } }))) throw new NotFoundException({ code: 'REPORT_TARGET_NOT_FOUND', message: '举报目标不存在' });
      } else if (dto.targetType === 'USER') {
        if (!UUID_RE.test(targetId)) throw new NotFoundException({ code: 'REPORT_TARGET_NOT_FOUND', message: '举报目标不存在' });
        if (!(await tx.user.findUnique({ where: { id: targetId }, select: { id: true } }))) throw new NotFoundException({ code: 'REPORT_TARGET_NOT_FOUND', message: '举报目标不存在' });
      } else {
        if (!/^\d{1,19}$/.test(targetId)) throw new NotFoundException({ code: 'REPORT_TARGET_NOT_FOUND', message: '举报目标不存在' });
        let visible = false;
        try {
          const entry = await tx.conversationEntry.findUnique({ where: { id: BigInt(targetId) }, select: { conversationId: true } });
          if (entry) {
            const participant = await tx.conversationParticipant.findUnique({
              where: { conversationId_userId: { conversationId: entry.conversationId, userId: actor.id } },
              select: { userId: true },
            });
            visible = Boolean(participant);
          }
        } catch {
          visible = false;
        }
        if (!visible) throw new NotFoundException({ code: 'REPORT_TARGET_NOT_FOUND', message: '举报目标不存在' });
      }
      const open = await tx.report.findFirst({
        where: { reporterId: actor.id, targetType: dto.targetType, targetId, status: { in: ['OPEN', 'IN_REVIEW'] } },
        select: { id: true },
      });
      if (open) conflict('REPORT_ALREADY_OPEN', '你已举报该目标，请等待处理结果', { reportId: open.id });
      let report;
      try {
        report = await tx.report.create({
          data: { targetType: dto.targetType, targetId, reporterId: actor.id, reasonCode: dto.reasonCode, detail, status: 'OPEN', scanStatus: 'PENDING', createdAt: now },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          conflict('REPORT_ALREADY_OPEN', '你已举报该目标，请等待处理结果');
        }
        throw error;
      }
      await tx.contentScanTask.create({ data: { targetType: 'REPORT', targetId: report.id, status: 'PENDING', attempts: 0, nextAttemptAt: now, createdAt: now } });
      const response = { data: this.reportView(report) };
      await this.audit.record({
        actorType: 'USER', actorId: actor.id, action: 'REPORT_CREATED', targetType: 'REPORT', targetId: report.id,
        metadata: { targetType: dto.targetType, targetId, reasonCode: dto.reasonCode }, requestId,
      }, tx);
      await tx.idempotencyRecord.create({
        data: { userId: actor.id, scope: 'report.create', key, requestHash, responseStatus: 201, responseJson: response as unknown as Prisma.InputJsonValue, createdAt: now, expiresAt: new Date(now.getTime() + this.ttlHours() * 3_600_000) },
      });
      return response;
    });
  }

  private async paginate(client: PrismaService | Prisma.TransactionClient, model: 'report' | 'appeal' | 'enforcementCase', where: Record<string, unknown>, query: CursorQueryDto): Promise<{ rows: any[]; nextCursor: string | null }> {
    const limit = query.limit ?? 20;
    let decoded: { t: string; i: string } | null = null;
    if (query.cursor) {
      try {
        const parsed = JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')) as { t?: string; i?: string };
        if (!parsed.t || !parsed.i || !UUID_RE.test(parsed.i) || Number.isNaN(Date.parse(parsed.t))) throw new Error('bad');
        decoded = { t: parsed.t, i: parsed.i };
      } catch { throw new BadRequestException({ code: 'INVALID_CURSOR', message: '分页游标无效' }); }
    }
    const withCursor = decoded
      ? { AND: [where, { OR: [{ createdAt: { lt: new Date(decoded.t) } }, { createdAt: new Date(decoded.t), id: { lt: decoded.i } }] }] }
      : where;
    const delegate = client[model] as unknown as { findMany: (args: unknown) => Promise<any[]> };
    const rows = await delegate.findMany({ where: withCursor, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1 });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return { rows: page, nextCursor: hasMore && last?.createdAt ? Buffer.from(JSON.stringify({ t: last.createdAt.toISOString(), i: last.id }), 'utf8').toString('base64url') : null };
  }

  async myReports(userId: string, query: CursorQueryDto) {
    const page = await this.paginate(this.prisma, 'report', { reporterId: userId }, query);
    const total = await this.prisma.report.count({ where: { reporterId: userId } });
    return { data: { items: page.rows.map((row) => this.reportView(row)), nextCursor: page.nextCursor }, meta: { total } };
  }

  private appealView(appeal: any) {
    return {
      id: appeal.id, caseId: appeal.caseId, appellantUserId: appeal.appellantUserId,
      statement: appeal.statement, evidenceRefs: appeal.evidenceRefs ?? [],
      status: appeal.status, scanStatus: appeal.scanStatus, decisionNote: appeal.decisionNote,
      resultingStatus: appeal.resultingStatus, createdAt: appeal.createdAt.toISOString(), decidedAt: appeal.decidedAt?.toISOString() ?? null,
      case: appeal.case ? { id: appeal.case.id, caseType: appeal.case.caseType, status: appeal.case.status, reasonCode: appeal.case.reasonCode, listingId: appeal.case.listingId } : undefined,
      listing: appeal.listing ? { id: appeal.listing.id, title: appeal.listing.title, status: appeal.listing.status, priceCents: appeal.listing.priceCents, coverPlaceholder: coverPlaceholderFor(appeal.listing.category) } : undefined,
    };
  }

  private caseView(c: any, latestAppeal: any | null, cancelledReservationId?: string | null) {
    return {
      id: c.id, listingId: c.listingId, caseType: c.caseType, status: c.status,
      reasonCode: c.reasonCode, reasonDetail: c.reasonDetail, ruleBasis: c.ruleBasis,
      evidenceRefs: Array.isArray(c.evidenceRefs) ? c.evidenceRefs : [], previousListingStatus: c.previousListingStatus,
      createdAt: c.createdAt.toISOString(), revokedAt: c.revokedAt?.toISOString() ?? null, restorationStatus: c.restorationStatus,
      listing: c.listing ? { id: c.listing.id, title: c.listing.title, priceCents: c.listing.priceCents, status: c.listing.status, coverPlaceholder: coverPlaceholderFor(c.listing.category) } : undefined,
      latestAppeal: latestAppeal ? this.appealView({ ...latestAppeal, case: c, listing: c.listing }) : null,
      ...(cancelledReservationId !== undefined ? { cancelledReservationId } : {}),
    };
  }

  async createAppeal(caseId: string, actor: { id: string; openid: string }, dto: CreateAppealDto, requestId?: string) {
    const statement = trim(dto.statement);
    if (chars(statement) < 1 || chars(statement) > 2000) throw new UnprocessableEntityException({ code: 'APPEAL_STATEMENT_INVALID', message: '申诉说明 1–2000 字必填' });
    const evidenceRefs = this.validateEvidence(dto.evidenceRefs);
    const preCase = await this.prisma.enforcementCase.findUnique({ where: { id: caseId }, select: { listingId: true } });
    if (!preCase) throw new NotFoundException({ code: 'ENFORCEMENT_CASE_NOT_FOUND', message: '处置记录不存在' });
    return this.prisma.$transaction(async (tx) => {
      // Same listing-first lock order as enforcement/ban/decision prevents a new appeal racing a revoke.
      await tx.$queryRaw`SELECT id FROM listings WHERE id = ${preCase.listingId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM enforcement_cases WHERE id = ${caseId}::uuid FOR UPDATE`;
      const c = await tx.enforcementCase.findUnique({ where: { id: caseId }, include: { listing: { select: { sellerId: true } } } });
      if (!c || c.listing.sellerId !== actor.id) throw new NotFoundException({ code: 'ENFORCEMENT_CASE_NOT_FOUND', message: '处置记录不存在' });
      if (c.status !== 'ACTIVE') conflict('CASE_NOT_APPEALABLE', '该处置已撤销，无需再次申诉', { latestStatus: c.status });
      const pending = await tx.appeal.findFirst({ where: { caseId, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } }, select: { id: true } });
      if (pending) conflict('APPEAL_ALREADY_PENDING', '该处置单已有未决申诉', { appealId: pending.id });
      const now = await this.dbNow(tx);
      let appeal;
      try {
        appeal = await tx.appeal.create({
          data: { caseId, appellantUserId: actor.id, statement, evidenceRefs: evidenceRefs as unknown as Prisma.InputJsonValue, status: 'SUBMITTED', scanStatus: 'PENDING', createdAt: now },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') conflict('APPEAL_ALREADY_PENDING', '该处置单已有未决申诉');
        throw error;
      }
      await tx.contentScanTask.create({ data: { targetType: 'APPEAL', targetId: appeal.id, status: 'PENDING', attempts: 0, nextAttemptAt: now, createdAt: now } });
      await this.audit.record({ actorType: 'USER', actorId: actor.id, action: 'APPEAL_SUBMITTED', targetType: 'APPEAL', targetId: appeal.id, metadata: { caseId }, requestId }, tx);
      return { data: this.appealView({ ...appeal, case: c, listing: await tx.listing.findUniqueOrThrow({ where: { id: c.listingId } }) }) };
    });
  }

  async myAppeals(userId: string, query: CursorQueryDto) {
    const page = await this.paginate(this.prisma, 'appeal', { appellantUserId: userId }, query);
    const rows = await this.prisma.appeal.findMany({ where: { id: { in: page.rows.map((row) => row.id) } }, include: { case: { include: { listing: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return { data: { items: rows.map((row) => this.appealView({ ...row, listing: row.case.listing })), nextCursor: page.nextCursor } };
  }

  async myCases(userId: string, query: AdminCaseQueryDto) {
    const page = await this.paginate(this.prisma, 'enforcementCase', { listing: { sellerId: userId }, ...(query.status ? { status: query.status } : {}) }, query);
    const full = await this.prisma.enforcementCase.findMany({ where: { id: { in: page.rows.map((row) => row.id) } }, include: { listing: true, appeals: { orderBy: { createdAt: 'desc' }, take: 1 } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const map = new Map(full.map((c) => [c.id, c]));
    return { data: { items: page.rows.map((row) => { const c = map.get(row.id)!; return this.caseView(c, c.appeals[0] ?? null); }), nextCursor: page.nextCursor } };
  }

  async myCaseDetail(id: string, userId: string) {
    const c = await this.prisma.enforcementCase.findUnique({ where: { id }, include: { listing: true, appeals: { orderBy: { createdAt: 'desc' }, take: 1 } } });
    if (!c || c.listing.sellerId !== userId) throw new NotFoundException({ code: 'ENFORCEMENT_CASE_NOT_FOUND', message: '处置记录不存在' });
    return { data: this.caseView(c, c.appeals[0] ?? null) };
  }

  private async enforceListingInTx(
    tx: Prisma.TransactionClient, listingId: string, action: 'FORCE_DELIST' | 'PERMANENT_REMOVE',
    admin: AdminUser, fields: ReturnType<GovernanceService['validateEnforcementFields']>, requestId?: string, requestIdForAudit?: string,
  ) {
    const now = await this.dbNow(tx);
    const listing = await tx.listing.findFirst({ where: { id: listingId } });
    if (!listing) throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
    const disallowed = action === 'FORCE_DELIST' && listing.status === 'SOLD';
    if (listing.status === 'REMOVED') conflict('LISTING_ALREADY_REMOVED', '书目已被永久移除，不重复创建处置单', { latestStatus: listing.status });
    if (action === 'FORCE_DELIST' && listing.status === 'FORCE_DELISTED') conflict('LISTING_ALREADY_FORCE_DELISTED', '书目已被强制下架，不重复创建处置单', { latestStatus: listing.status });
    if (disallowed) conflict('LISTING_NOT_ELIGIBLE_FOR_FORCE_DELIST', '已售出书目不可强制下架，可按规则永久移除', { latestStatus: listing.status });
    const activeReservation = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT id, status::text AS status FROM reservations WHERE listing_id = ${listingId}::uuid AND status IN ('PENDING_CONFIRMATION', 'CONFIRMED')
      ORDER BY id LIMIT 1 FOR UPDATE
    `;
    let cancelledReservationId: string | null = null;
    let previousReservationStatus: string | null = null;
    if (activeReservation[0]) {
      cancelledReservationId = activeReservation[0].id;
      previousReservationStatus = activeReservation[0].status;
      await tx.reservation.update({
        where: { id: cancelledReservationId },
        data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: 'PLATFORM', cancelReason: '平台处置' },
      });
    }
    const c = await tx.enforcementCase.create({
      data: { listingId, caseType: action, status: 'ACTIVE', reasonCode: fields.reasonCode, reasonDetail: fields.reasonDetail, ruleBasis: fields.ruleBasis, evidenceRefs: fields.evidenceRefs as unknown as Prisma.InputJsonValue, previousListingStatus: listing.status, createdByAdminId: admin.id, createdAt: now },
      include: { listing: true },
    });
    if (cancelledReservationId) {
      await this.audit.record({
        actorType: 'ADMIN', actorId: admin.id, action: 'RESERVATION_CANCELLED', targetType: 'RESERVATION', targetId: cancelledReservationId,
        metadata: { previousStatus: previousReservationStatus, status: 'CANCELLED', cancelledBy: 'PLATFORM', cancelReason: '平台处置', caseId: c.id, listingId }, requestId: requestId ?? requestIdForAudit,
      }, tx);
    }
    const newStatus = action === 'FORCE_DELIST' ? 'FORCE_DELISTED' : 'REMOVED';
    await tx.listing.update({ where: { id: listingId }, data: { status: newStatus } });
    await this.audit.record({
      actorType: 'ADMIN', actorId: admin.id, action: action === 'FORCE_DELIST' ? 'LISTING_FORCE_DELISTED' : 'LISTING_PERMANENTLY_REMOVED', targetType: 'LISTING', targetId: listingId,
      metadata: { caseId: c.id, caseType: action, reasonCode: fields.reasonCode, previousStatus: listing.status, newStatus, cancelledReservationId }, requestId: requestId ?? requestIdForAudit,
    }, tx);
    return { case: c, view: this.caseView({ ...c, listing: { ...listing, status: newStatus } }, null, cancelledReservationId) };
  }

  async enforceListing(listingId: string, action: 'FORCE_DELIST' | 'PERMANENT_REMOVE', admin: AdminUser, dto: EnforcementFieldsDto, rawKey: string | undefined, requestId?: string) {
    const key = this.requireIdempotencyKey(rawKey);
    const fields = this.validateEnforcementFields(dto);
    const reportId = dto.reportId;
    const requestHash = hash({ listingId, action, ...fields, reportId: reportId ?? null });
    const scope = 'admin.enforcement';
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${admin.id}:${scope}:${key}`}))`;
      const replay = await this.idempotencyReplay(tx, admin.id, scope, key, requestHash, await this.dbNow(tx));
      if (replay) return replay as { data: ReturnType<GovernanceService['caseView']> };
      if (reportId) {
        const reportRows = await tx.$queryRaw<Array<{ status: string; targetType: string; targetId: string }>>`
          SELECT status::text AS status, target_type::text AS "targetType", target_id AS "targetId" FROM reports WHERE id = ${reportId}::uuid FOR UPDATE
        `;
        const report = reportRows[0];
        if (!report || report.targetType !== 'LISTING' || report.targetId !== listingId) {
          throw new NotFoundException({ code: 'REPORT_TARGET_NOT_FOUND', message: '举报不存在或与书目不匹配' });
        }
        if (!['OPEN', 'IN_REVIEW'].includes(report.status)) {
          conflict('INVALID_STATE_TRANSITION', '举报已被处理，不能基于过期举报执行处置', { latestStatus: report.status });
        }
      }
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM listings WHERE id = ${listingId}::uuid FOR UPDATE`;
      if (!locked[0]) throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
      const result = await this.enforceListingInTx(tx, listingId, action, admin, fields, requestId);
      const now = await this.dbNow(tx);
      const response = { data: result.view };
      await tx.idempotencyRecord.create({
        data: { userId: admin.id, scope, key, requestHash, responseStatus: 201, responseJson: response as unknown as Prisma.InputJsonValue, createdAt: now, expiresAt: new Date(now.getTime() + this.ttlHours() * 3_600_000) },
      });
      return response;
    });
  }

  async banUser(userId: string, admin: AdminUser, dto: EnforcementFieldsDto, requestId?: string) {
    if (dto.reportId !== undefined) throw new BadRequestException({ code: 'VALIDATION_ERROR', message: '封禁请求不接受 reportId' });
    const fields = this.validateEnforcementFields(dto);
    return this.prisma.$transaction(async (tx) => {
      const lockedUsers = await tx.$queryRaw<Array<{ id: string; status: string; nickname: string }>>`
        SELECT id, status::text AS status, nickname FROM users WHERE id = ${userId}::uuid FOR UPDATE
      `;
      if (!lockedUsers[0]) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: '用户不存在' });
      const now = await this.dbNow(tx);
      if (lockedUsers[0].status === 'BANNED') {
        return { data: { user: { id: userId, nickname: lockedUsers[0].nickname, status: 'BANNED' }, alreadyBanned: true, affectedCases: [], affectedListingIds: [] } };
      }
      const listings = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM listings WHERE seller_id = ${userId}::uuid AND status IN ('ON_SALE', 'RESERVATION_PENDING', 'RESERVED')
        ORDER BY id ASC
      `;
      await tx.user.update({ where: { id: userId }, data: { status: 'BANNED', bannedAt: now, bannedReason: fields.reasonDetail } });
      const affectedCases: ReturnType<GovernanceService['caseView']>[] = [];
      for (const row of listings) {
        await tx.$queryRaw`SELECT id FROM listings WHERE id = ${row.id}::uuid FOR UPDATE`;
        const result = await this.enforceListingInTx(tx, row.id, 'FORCE_DELIST', admin, fields, requestId);
        affectedCases.push(result.view);
      }
      await this.audit.record({ actorType: 'ADMIN', actorId: admin.id, action: 'USER_BANNED', targetType: 'USER', targetId: userId, metadata: { reasonCode: fields.reasonCode, affectedListingIds: listings.map((row) => row.id) }, requestId }, tx);
      return { data: { user: { id: userId, nickname: lockedUsers[0].nickname, status: 'BANNED' }, alreadyBanned: false, affectedCases, affectedListingIds: listings.map((row) => row.id) } };
    });
  }

  async unbanUser(userId: string, admin: AdminUser, requestId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; status: string; nickname: string }>>`
        SELECT id, status::text AS status, nickname FROM users WHERE id = ${userId}::uuid FOR UPDATE
      `;
      if (!rows[0]) throw new NotFoundException({ code: 'USER_NOT_FOUND', message: '用户不存在' });
      if (rows[0].status !== 'BANNED') {
        return { data: { user: { id: userId, nickname: rows[0].nickname, status: rows[0].status }, alreadyActive: true, restoredListingIds: [] } };
      }
      await tx.user.update({ where: { id: userId }, data: { status: 'ACTIVE', bannedAt: null, bannedReason: null } });
      await this.audit.record({ actorType: 'ADMIN', actorId: admin.id, action: 'USER_UNBANNED', targetType: 'USER', targetId: userId, metadata: { restoredListingIds: [] }, requestId }, tx);
      return { data: { user: { id: userId, nickname: rows[0].nickname, status: 'ACTIVE' }, alreadyActive: false, restoredListingIds: [] } };
    });
  }

  async adminReports(query: AdminReportQueryDto) {
    const page = await this.paginate(this.prisma, 'report', { ...(query.status ? { status: query.status } : {}), ...(query.scanStatus ? { scanStatus: query.scanStatus } : {}) }, query);
    const total = await this.prisma.report.count({ where: { ...(query.status ? { status: query.status } : {}), ...(query.scanStatus ? { scanStatus: query.scanStatus } : {}) } });
    return { data: { items: await this.adminReportViews(page.rows), nextCursor: page.nextCursor }, meta: { total } };
  }

  private async adminReportViews(
    rows: Prisma.ReportGetPayload<Record<string, never>>[],
    client: PrismaService | Prisma.TransactionClient = this.prisma,
  ) {
    const ids = (values: string[]) => [...new Set(values)];
    const reporterIds = ids(rows.map((row) => row.reporterId));
    const listingIds = ids(rows.filter((row) => row.targetType === 'LISTING' && UUID_RE.test(row.targetId)).map((row) => row.targetId));
    const userIds = ids(rows.filter((row) => row.targetType === 'USER' && UUID_RE.test(row.targetId)).map((row) => row.targetId));
    const messageIds = rows.filter((row) => row.targetType === 'MESSAGE' && /^\d{1,19}$/.test(row.targetId)).flatMap((row) => {
      try { return [BigInt(row.targetId)]; } catch { return []; }
    });
    const [reporters, listings, users, entries] = await Promise.all([
      reporterIds.length ? client.user.findMany({ where: { id: { in: reporterIds } }, select: { id: true, nickname: true } }) : Promise.resolve([]),
      listingIds.length ? client.listing.findMany({ where: { id: { in: listingIds } }, select: { id: true, title: true, status: true, sellerId: true } }) : Promise.resolve([]),
      userIds.length ? client.user.findMany({ where: { id: { in: userIds } }, select: { id: true, nickname: true, status: true } }) : Promise.resolve([]),
      messageIds.length ? client.conversationEntry.findMany({ where: { id: { in: messageIds } }, select: { id: true, conversationId: true, actorUserId: true, kind: true, body: true, createdAt: true } }) : Promise.resolve([]),
    ]);
    const reporterMap = new Map(reporters.map((row) => [row.id, row]));
    const listingMap = new Map(listings.map((row) => [row.id, row]));
    const userMap = new Map(users.map((row) => [row.id, row]));
    const entryMap = new Map(entries.map((row) => [row.id.toString(), row]));
    return rows.map((row) => {
      const reporter = reporterMap.get(row.reporterId) ?? null;
      let target: Record<string, unknown>;
      if (row.targetType === 'LISTING') {
        target = { type: 'LISTING', id: row.targetId, listing: listingMap.get(row.targetId) ?? null };
      } else if (row.targetType === 'USER') {
        target = { type: 'USER', id: row.targetId, user: userMap.get(row.targetId) ?? null };
      } else {
        const entry = entryMap.get(row.targetId);
        const message = entry ? { id: entry.id.toString(), conversationId: entry.conversationId, actorUserId: entry.actorUserId, kind: entry.kind, body: entry.body, createdAt: entry.createdAt.toISOString() } : null;
        target = { type: 'MESSAGE', id: row.targetId, message };
      }
      return { ...this.reportView(row), reporter, handledByAdminId: row.handledByAdminId, target, needsPriorityReview: row.scanStatus === 'FLAGGED' };
    });
  }

  async resolveReport(id: string, admin: AdminUser, dto: ResolveReportDto, requestId?: string) {
    const note = trim(dto.resolutionNote);
    if (chars(note) < 1 || chars(note) > 500) throw new UnprocessableEntityException({ code: 'VALIDATION_ERROR', message: '处理说明 1–500 字必填' });
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM reports WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked[0]) throw new NotFoundException({ code: 'REPORT_NOT_FOUND', message: '举报不存在' });
      const report = await tx.report.findUniqueOrThrow({ where: { id } });
      if (report.status !== 'OPEN' && report.status !== 'IN_REVIEW') conflict('INVALID_STATE_TRANSITION', '举报已处理', { latestStatus: report.status });
      const now = await this.dbNow(tx);
      const updated = await tx.report.update({ where: { id }, data: { status: dto.status, handledByAdminId: admin.id, resolutionNote: note, handledAt: now } });
      await this.audit.record({ actorType: 'ADMIN', actorId: admin.id, action: dto.status === 'RESOLVED' ? 'REPORT_RESOLVED' : 'REPORT_DISMISSED', targetType: 'REPORT', targetId: id, metadata: { status: dto.status }, requestId }, tx);
      const [view] = await this.adminReportViews([updated], tx);
      return { data: view };
    });
  }

  private async adminAppealRows(where: Record<string, unknown>, query: CursorQueryDto) {
    const page = await this.paginate(this.prisma, 'appeal', where, query);
    const rows = await this.prisma.appeal.findMany({ where: { id: { in: page.rows.map((r) => r.id) } }, include: { case: { include: { listing: true } }, appellant: { select: { id: true, nickname: true, status: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return { rows, nextCursor: page.nextCursor };
  }

  private adminAppealView(row: any) {
    const base = this.appealView({ ...row, listing: row.case.listing });
    return {
      ...base,
      appellant: row.appellant,
      needsPriorityReview: row.scanStatus === 'FLAGGED',
      case: {
        id: row.case.id, listingId: row.case.listingId, caseType: row.case.caseType, status: row.case.status,
        reasonCode: row.case.reasonCode, reasonDetail: row.case.reasonDetail, ruleBasis: row.case.ruleBasis,
        evidenceRefs: row.case.evidenceRefs, previousListingStatus: row.case.previousListingStatus,
        createdByAdminId: row.case.createdByAdminId, createdAt: row.case.createdAt.toISOString(),
        revokedByAdminId: row.case.revokedByAdminId, revokedAt: row.case.revokedAt?.toISOString() ?? null,
        restorationStatus: row.case.restorationStatus,
      },
      listing: { ...base.listing, title: row.case.listing.title, status: row.case.listing.status, priceCents: row.case.listing.priceCents, coverPlaceholder: coverPlaceholderFor(row.case.listing.category) },
    };
  }

  async adminAppeals(query: AdminAppealQueryDto) {
    const where = { ...(query.status ? { status: query.status } : {}), ...(query.scanStatus ? { scanStatus: query.scanStatus } : {}) };
    const page = await this.adminAppealRows(where, query);
    const total = await this.prisma.appeal.count({ where });
    return { data: { items: page.rows.map((row) => this.adminAppealView(row)), nextCursor: page.nextCursor }, meta: { total } };
  }

  async decideAppeal(id: string, admin: AdminUser, dto: DecideAppealDto, requestId?: string) {
    const note = trim(dto.decisionNote);
    if (chars(note) < 1 || chars(note) > 500) throw new UnprocessableEntityException({ code: 'VALIDATION_ERROR', message: '复核说明 1–500 字必填' });
    if (dto.decision === 'REJECTED' && dto.restorationStatus !== undefined) throw new UnprocessableEntityException({ code: 'VALIDATION_ERROR', message: '驳回时不得指定恢复状态' });
    if (dto.decision === 'ACCEPTED') {
      if (admin.role !== AdminRole.SUPER_ADMIN) throw new ForbiddenException({ code: 'FORBIDDEN', message: '仅超级管理员可接受申诉并恢复书目' });
      if (!dto.restorationStatus) throw new UnprocessableEntityException({ code: 'VALIDATION_ERROR', message: '接受申诉必须指定 restorationStatus' });
    }
    const pre = await this.prisma.appeal.findUnique({ where: { id }, include: { case: { include: { listing: { select: { sellerId: true } } } } } });
    if (!pre) throw new NotFoundException({ code: 'APPEAL_NOT_FOUND', message: '申诉不存在' });
    const restoreOnSale = dto.decision === 'ACCEPTED' && dto.restorationStatus === 'ON_SALE';
    const outcome = await this.prisma.$transaction(async (tx) => {
      const listingId = pre.case.listingId;
      let sellerOpenid = '';
      if (restoreOnSale) {
        const sellers = await tx.$queryRaw<Array<{ status: string; openid: string }>>`
          SELECT status::text AS status, openid FROM users WHERE id = ${pre.case.listing.sellerId}::uuid FOR UPDATE
        `;
        if (sellers[0]?.status === 'BANNED') {
          throw new UnprocessableEntityException({ code: 'SELLER_BANNED', message: '卖家账号仍被封禁，不能恢复在售，可恢复为强制下架' });
        }
        sellerOpenid = sellers[0]?.openid ?? '';
      }
      await tx.$queryRaw`SELECT id FROM listings WHERE id = ${listingId}::uuid FOR UPDATE`;
      // Lock every active case of this listing in stable order before reading/revoking coverage.
      const lockedCases = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM enforcement_cases WHERE listing_id = ${listingId}::uuid AND status = 'ACTIVE' ORDER BY id FOR UPDATE
      `;
      await tx.$queryRaw`SELECT id FROM appeals WHERE id = ${id}::uuid FOR UPDATE`;
      const appeal = await tx.appeal.findUniqueOrThrow({ where: { id } });
      const c = await tx.enforcementCase.findUniqueOrThrow({ where: { id: pre.caseId }, include: { listing: true } });
      if (!['SUBMITTED', 'UNDER_REVIEW'].includes(appeal.status) || c.status !== 'ACTIVE') {
        return { conflict: true as const, latestStatus: appeal.status, caseStatus: c.status };
      }
      const now = await this.dbNow(tx);
      if (dto.decision === 'REJECTED') {
        const updated = await tx.appeal.update({ where: { id }, data: { status: 'REJECTED', decisionNote: note, reviewedByAdminId: admin.id, decidedAt: now } });
        await this.audit.record({ actorType: 'ADMIN', actorId: admin.id, action: 'APPEAL_REJECTED', targetType: 'APPEAL', targetId: id, metadata: { caseId: c.id, listingId }, requestId }, tx);
        return { row: updated } as const;
      }
      const restore = dto.restorationStatus!;
      const otherActive = await tx.enforcementCase.findFirst({
        where: { listingId, status: 'ACTIVE', id: { not: c.id } },
        select: { id: true }, orderBy: { createdAt: 'asc' },
      });
      if (otherActive && c.caseType !== 'PERMANENT_REMOVE') {
        conflict('LISTING_HAS_OTHER_ACTIVE_ENFORCEMENT', '该书目仍有其他生效处置，不能通过旧处置单申诉恢复', { caseId: otherActive.id });
      }
      const coveredCases = lockedCases;
      const pendingOther = await tx.appeal.findFirst({
        where: { caseId: { in: coveredCases.map((row) => row.id) }, id: { not: id }, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
        select: { id: true, caseId: true }, orderBy: { createdAt: 'asc' },
      });
      if (pendingOther) {
        conflict('OTHER_PENDING_APPEALS_EXIST', '该书目另有未决申诉，请先处理后再接受本申诉', { appealId: pendingOther.id, caseId: pendingOther.caseId });
      }
      if (restore === 'ON_SALE') {
        const completed = await tx.reservation.findFirst({ where: { listingId, status: 'COMPLETED' }, select: { id: true } });
        if (completed || c.listing.status === 'SOLD') {
          throw new UnprocessableEntityException({ code: 'SOLD_LISTING_CANNOT_RESTORE_ON_SALE', message: '该预约已完成成交，不能恢复在售；仅可恢复为强制下架' });
        }
        try {
          const result = await withProviderTimeout(this.contentSecurity.checkText({ scene: 'listing_restore', openid: sellerOpenid, text: [c.listing.title, c.listing.conditionNote].join('\n') }));
          if (result && typeof result === 'object' && result.flagged) {
            throw new UnprocessableEntityException({ code: 'RESTORATION_CONTENT_NOT_COMPLIANT', message: '书目内容重新校验未通过，可恢复为强制下架' });
          }
        } catch (error) {
          if (error instanceof UnprocessableEntityException) throw error;
          throw new ServiceUnavailableException({ code: 'CONTENT_SECURITY_UNAVAILABLE', message: '内容安全服务暂时不可用，请稍后重试' });
        }
      }
      const updated = await tx.appeal.update({ where: { id }, data: { status: 'ACCEPTED', decisionNote: note, reviewedByAdminId: admin.id, decidedAt: now, resultingStatus: restore } });
      await tx.enforcementCase.updateMany({ where: { id: { in: coveredCases.map((row) => row.id) } }, data: { status: 'REVOKED', revokedByAdminId: admin.id, revokedAt: now, restorationStatus: restore } });
      await tx.listing.update({ where: { id: listingId }, data: { status: restore } });
      let rectificationCaseId: string | null = null;
      if (restore === 'FORCE_DELISTED') {
        const rectification = await tx.enforcementCase.create({
          data: { listingId, caseType: 'FORCE_DELIST', status: 'ACTIVE', reasonCode: c.reasonCode, reasonDetail: '申诉复核通过，需完成整改后再次申请复核', ruleBasis: c.ruleBasis, evidenceRefs: [] as Prisma.InputJsonValue, previousListingStatus: c.listing.status, createdByAdminId: admin.id, createdAt: now },
        });
        rectificationCaseId = rectification.id;
      }
      await this.audit.record({ actorType: 'ADMIN', actorId: admin.id, action: 'APPEAL_ACCEPTED', targetType: 'APPEAL', targetId: id, metadata: { appealId: id, caseId: c.id, listingId, resultingStatus: restore, revokedCaseIds: coveredCases.map((row) => row.id), rectificationCaseId }, requestId }, tx);
      return { row: updated } as const;
    }, { timeout: 15_000, maxWait: 10_000 });
    if ('conflict' in outcome) conflict('INVALID_STATE_TRANSITION', '该申诉已处理或处置单已撤销', { latestStatus: outcome.latestStatus, caseStatus: outcome.caseStatus });
    const full = await this.prisma.appeal.findUniqueOrThrow({ where: { id }, include: { case: { include: { listing: true } }, appellant: { select: { id: true, nickname: true, status: true } } } });
    return { data: this.adminAppealView(full) };
  }

  async auditLogs(query: AuditQueryDto) {
    const limit = query.limit ?? 20;
    let before: bigint | null = null;
    if (query.cursor !== undefined) {
      if (!/^\d{1,19}$/.test(query.cursor)) throw new BadRequestException({ code: 'INVALID_CURSOR', message: '审计日志游标无效' });
      before = BigInt(query.cursor);
      if (before > 9223372036854775807n) throw new BadRequestException({ code: 'INVALID_CURSOR', message: '审计日志游标无效' });
    }
    const where = buildAuditWhere(query, { beforeId: before });
    const rows = await this.prisma.$queryRaw<AuditRow[]>(Prisma.sql`
      SELECT id, actor_type, actor_id, action, target_type, target_id,
             metadata::text AS metadata_text, request_id, created_at
      FROM audit_logs
      WHERE ${where}
      ORDER BY id DESC
      LIMIT ${limit + 1}
    `);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      data: {
        items: page.map((row) => ({
          id: row.id.toString(),
          actorType: row.actor_type,
          actorId: row.actor_id,
          action: row.action,
          targetType: row.target_type,
          targetId: row.target_id,
          metadata: parseAuditMetadata(row.metadata_text),
          requestId: row.request_id,
          createdAt: row.created_at.toISOString(),
        })),
        nextCursor: hasMore && page.length ? page[page.length - 1].id.toString() : null,
      },
      meta: {},
    };
  }
}
