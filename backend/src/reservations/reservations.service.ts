import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ListingCategory,
  ListingCoverSource,
  ListingStatus,
  Prisma,
  ReservationCancelActor,
  ReservationStatus,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { CatalogConfigService, BookingSettings } from '../catalog-config/catalog-config.service';
import { ConversationsService } from '../conversations/conversations.service';
import {
  CONTENT_SECURITY_PROVIDER,
  ContentSecurityProvider,
} from '../integrations/content-security/content-security.port';
import { coverPlaceholderFor } from '../listings/listing-cover';
import { PrismaService } from '../prisma/prisma.service';
import {
  BUSINESS_TIMEZONE,
  findBookableSlot,
  formatShanghaiDateTime,
  type BookableSlot,
} from './booking-time';
import { CreateReservationDto } from './dto/create-reservation.dto';
import { ListMyReservationsDto } from './dto/list-my-reservations.dto';

const RESERVATION_CREATE_SCOPE = 'reservation.create';
const EXPIRY_LOCK_KEY = 731947201;
const ACTIVE_RESERVATION_STATUSES: ReservationStatus[] = ['PENDING_CONFIRMATION', 'CONFIRMED'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ReservationAction = 'accept' | 'reject' | 'cancel' | 'complete';
type ActorRole = 'buyer' | 'seller';

interface ReservationCursor {
  bucket: 0 | 1;
  at: Date;
  id: string;
}

interface ReservationRow {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  status: ReservationStatus;
  storedStatus: ReservationStatus;
  slotStart: Date;
  slotEnd: Date;
  locationId: string;
  locationNameSnapshot: string;
  note: string;
  confirmationDeadline: Date;
  respondedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancelledBy: ReservationCancelActor | null;
  cancelReason: string | null;
  rejectReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  listingTitle: string;
  listingAuthor: string;
  listingPriceCents: number;
  listingStatus: ListingStatus;
  listingCategory: ListingCategory;
  listingCoverSource: ListingCoverSource;
  listingCoverImageKey: string | null;
  counterpartId: string;
  counterpartNickname: string;
  counterpartAvatarKey: string;
  conversationId: string | null;
  sortBucket?: number;
}

export interface ReservationActions {
  canAccept: boolean;
  canReject: boolean;
  canCancel: boolean;
  canComplete: boolean;
}

export interface ReservationView {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  status: ReservationStatus;
  slotStart: string;
  slotEnd: string;
  locationId: string;
  locationNameSnapshot: string;
  note: string;
  confirmationDeadline: string;
  respondedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: ReservationCancelActor | null;
  cancelReason: string | null;
  rejectReason: string | null;
  isOverdue: boolean;
  createdAt: string;
  updatedAt: string;
  listing: {
    id: string;
    title: string;
    author: string;
    priceCents: number;
    status: ListingStatus;
    coverPlaceholder: string;
    coverSource: ListingCoverSource;
    coverImageKey: string | null;
  };
  counterpart: { id: string; nickname: string; avatarKey: string };
  conversationId: string | null;
  canEnterConversation: boolean;
  actions: ReservationActions;
}

export interface ReservationCreateResult {
  data: {
    reservation: ReservationView;
    conversationId: string;
    cardEntryId: string;
  };
}

interface ParsedCreate {
  slotStart: Date;
  locationId: string;
  note: string;
}

interface ValidatedCreate extends ParsedCreate {
  sellerId: string;
  sellerNickname: string;
  sellerAvatarKey: string;
  listingTitle: string;
  listingAuthor: string;
  listingPriceCents: number;
  listingStatus: ListingStatus;
  listingCategory: ListingCategory;
  slotEnd: Date;
  locationNameSnapshot: string;
  confirmationDeadline: Date;
  settings: BookingSettings;
}

function encodeReservationCursor(cursor: ReservationCursor): string {
  return Buffer.from(
    JSON.stringify({ b: cursor.bucket, t: cursor.at.toISOString(), i: cursor.id }),
    'utf8',
  ).toString('base64url');
}

function decodeReservationCursor(value: string): ReservationCursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as {
      b?: unknown;
      t?: unknown;
      i?: unknown;
    };
    if ((parsed.b !== 0 && parsed.b !== 1) || typeof parsed.t !== 'string' || typeof parsed.i !== 'string') {
      throw new Error('shape');
    }
    if (!UUID_PATTERN.test(parsed.i)) {
      throw new Error('id');
    }
    const at = new Date(parsed.t);
    const year = at.getUTCFullYear();
    if (Number.isNaN(at.getTime()) || year < 1970 || year > 9999) {
      throw new Error('date');
    }
    return { bucket: parsed.b, at, id: parsed.i };
  } catch {
    throw new BadRequestException({ code: 'INVALID_CURSOR', message: '分页游标无效' });
  }
}

@Injectable()
export class ReservationsService {
  private readonly logger = new Logger(ReservationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly catalog: CatalogConfigService,
    private readonly conversations: ConversationsService,
    private readonly audit: AuditService,
    @Inject(CONTENT_SECURITY_PROVIDER) private readonly contentSecurity: ContentSecurityProvider,
  ) {}

  private async dbNow(
    client: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<Date> {
    const rows = await client.$queryRaw<Array<{ now: Date }>>`
      SELECT date_trunc('milliseconds', clock_timestamp()) AS now
    `;
    return rows[0].now;
  }

  private actionsFor(status: ReservationStatus, role: ActorRole): ReservationActions {
    if (role === 'buyer') {
      return {
        canAccept: false,
        canReject: false,
        canCancel: status === 'PENDING_CONFIRMATION' || status === 'CONFIRMED',
        canComplete: false,
      };
    }
    return {
      canAccept: status === 'PENDING_CONFIRMATION',
      canReject: status === 'PENDING_CONFIRMATION',
      canCancel: status === 'CONFIRMED',
      canComplete: status === 'CONFIRMED',
    };
  }

  private toView(row: ReservationRow, viewerId: string, now: Date): ReservationView {
    const role: ActorRole = row.buyerId === viewerId ? 'buyer' : 'seller';
    return {
      id: row.id,
      listingId: row.listingId,
      buyerId: row.buyerId,
      sellerId: row.sellerId,
      status: row.status,
      slotStart: row.slotStart.toISOString(),
      slotEnd: row.slotEnd.toISOString(),
      locationId: row.locationId,
      locationNameSnapshot: row.locationNameSnapshot,
      note: row.note,
      confirmationDeadline: row.confirmationDeadline.toISOString(),
      respondedAt: row.respondedAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      cancelledBy: row.cancelledBy,
      cancelReason: row.cancelReason,
      rejectReason: row.rejectReason,
      isOverdue:
        row.storedStatus === 'CONFIRMED' && now.getTime() > row.slotEnd.getTime(),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      listing: {
        id: row.listingId,
        title: row.listingTitle,
        author: row.listingAuthor,
        priceCents: row.listingPriceCents,
        status: row.listingStatus,
        coverPlaceholder: coverPlaceholderFor(row.listingCategory),
        coverSource: row.listingCoverSource,
        coverImageKey: row.listingCoverImageKey,
      },
      counterpart: {
        id: row.counterpartId,
        nickname: row.counterpartNickname,
        avatarKey: row.counterpartAvatarKey,
      },
      conversationId: row.conversationId,
      canEnterConversation: Boolean(row.conversationId),
      actions: this.actionsFor(row.status, role),
    };
  }

  private async getReservationViewWith(
    client: Prisma.TransactionClient | PrismaService,
    id: string,
    viewerId: string,
    now: Date,
  ): Promise<ReservationView | null> {
    const rows = await client.$queryRaw<ReservationRow[]>`
      SELECT r.id, r.listing_id AS "listingId", r.buyer_id AS "buyerId", r.seller_id AS "sellerId",
             CASE WHEN r.status = 'PENDING_CONFIRMATION' AND r.confirmation_deadline <= ${now}
                  THEN 'EXPIRED'::"ReservationStatus" ELSE r.status END AS status,
             r.status AS "storedStatus",
             r.slot_start AS "slotStart", r.slot_end AS "slotEnd",
             r.location_id AS "locationId", r.location_name_snapshot AS "locationNameSnapshot",
             r.note, r.confirmation_deadline AS "confirmationDeadline",
             r.responded_at AS "respondedAt", r.completed_at AS "completedAt",
             r.cancelled_at AS "cancelledAt", r.cancelled_by AS "cancelledBy",
             r.cancel_reason AS "cancelReason", r.reject_reason AS "rejectReason",
             r.created_at AS "createdAt", r.updated_at AS "updatedAt",
             l.title AS "listingTitle", l.author AS "listingAuthor",
             l.price_cents AS "listingPriceCents", l.status AS "listingStatus",
             l.category AS "listingCategory",
             l.cover_source AS "listingCoverSource", l.cover_image_key AS "listingCoverImageKey",
             other.id AS "counterpartId", other.nickname AS "counterpartNickname",
             other.avatar_key AS "counterpartAvatarKey",
             c.id AS "conversationId"
      FROM reservations r
      JOIN listings l ON l.id = r.listing_id
      JOIN users other ON other.id = CASE WHEN r.buyer_id = ${viewerId}::uuid THEN r.seller_id ELSE r.buyer_id END
      LEFT JOIN conversations c ON c.listing_id = r.listing_id AND c.buyer_id = r.buyer_id
      WHERE r.id = ${id}::uuid
        AND (r.buyer_id = ${viewerId}::uuid OR r.seller_id = ${viewerId}::uuid)
      LIMIT 1
    `;
    return rows[0] ? this.toView(rows[0], viewerId, now) : null;
  }

  async getReservationView(
    id: string,
    viewerId: string,
    nowOverride?: Date,
  ): Promise<ReservationView> {
    const now = nowOverride ?? (await this.dbNow());
    const view = await this.getReservationViewWith(this.prisma, id, viewerId, now);
    if (!view) {
      throw new NotFoundException({ code: 'RESERVATION_NOT_FOUND', message: '预约不存在或不可查看' });
    }
    return view;
  }

  async getDetail(id: string, viewerId: string): Promise<{ data: ReservationView }> {
    return { data: await this.getReservationView(id, viewerId) };
  }

  async listMine(
    userId: string,
    query: ListMyReservationsDto,
  ): Promise<{ items: ReservationView[]; nextCursor: string | null; pendingCount: number }> {
    const now = await this.dbNow();
    const limit = query.limit ?? 20;
    const cursor = query.cursor ? decodeReservationCursor(query.cursor) : undefined;
    const ownerColumn = query.role === 'buyer' ? Prisma.sql`r.buyer_id` : Prisma.sql`r.seller_id`;
    const bucketSql =
      query.role === 'seller'
        ? Prisma.sql`CASE WHEN r.status = 'PENDING_CONFIRMATION' AND r.confirmation_deadline > ${now} THEN 0 ELSE 1 END`
        : Prisma.sql`(SELECT 0)`;
    const cursorFilter = cursor
      ? Prisma.sql`AND (
          ${bucketSql} > ${cursor.bucket}
          OR (${bucketSql} = ${cursor.bucket} AND (r.created_at, r.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid))
        )`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<ReservationRow[]>(Prisma.sql`
      SELECT r.id, r.listing_id AS "listingId", r.buyer_id AS "buyerId", r.seller_id AS "sellerId",
             CASE WHEN r.status = 'PENDING_CONFIRMATION' AND r.confirmation_deadline <= ${now}
                  THEN 'EXPIRED'::"ReservationStatus" ELSE r.status END AS status,
             r.status AS "storedStatus",
             r.slot_start AS "slotStart", r.slot_end AS "slotEnd",
             r.location_id AS "locationId", r.location_name_snapshot AS "locationNameSnapshot",
             r.note, r.confirmation_deadline AS "confirmationDeadline",
             r.responded_at AS "respondedAt", r.completed_at AS "completedAt",
             r.cancelled_at AS "cancelledAt", r.cancelled_by AS "cancelledBy",
             r.cancel_reason AS "cancelReason", r.reject_reason AS "rejectReason",
             r.created_at AS "createdAt", r.updated_at AS "updatedAt",
             l.title AS "listingTitle", l.author AS "listingAuthor",
             l.price_cents AS "listingPriceCents", l.status AS "listingStatus",
             l.category AS "listingCategory",
             l.cover_source AS "listingCoverSource", l.cover_image_key AS "listingCoverImageKey",
             other.id AS "counterpartId", other.nickname AS "counterpartNickname",
             other.avatar_key AS "counterpartAvatarKey",
             c.id AS "conversationId",
             ${bucketSql} AS "sortBucket"
      FROM reservations r
      JOIN listings l ON l.id = r.listing_id
      JOIN users other ON other.id = CASE WHEN r.buyer_id = ${userId}::uuid THEN r.seller_id ELSE r.buyer_id END
      LEFT JOIN conversations c ON c.listing_id = r.listing_id AND c.buyer_id = r.buyer_id
      WHERE ${ownerColumn} = ${userId}::uuid
        ${cursorFilter}
      ORDER BY ${bucketSql} ASC, r.created_at DESC, r.id DESC
      LIMIT ${limit + 1}
    `);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    let pendingCount = 0;
    if (query.role === 'seller') {
      const counts = await this.prisma.$queryRaw<Array<{ pendingCount: number }>>`
        SELECT COUNT(*)::int AS "pendingCount"
        FROM reservations
        WHERE seller_id = ${userId}::uuid
          AND status = 'PENDING_CONFIRMATION'
          AND confirmation_deadline > ${now}
      `;
      pendingCount = counts[0]?.pendingCount ?? 0;
    }
    return {
      items: page.map((row) => this.toView(row, userId, now)),
      nextCursor:
        hasMore && last
          ? encodeReservationCursor({
              bucket: (last.sortBucket ?? 0) as 0 | 1,
              at: last.createdAt,
              id: last.id,
            })
          : null,
      pendingCount,
    };
  }

  private parseCreate(dto: CreateReservationDto): ParsedCreate {
    if (!/(Z|[+-]\d{2}:\d{2})$/i.test(dto.slotStart)) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'slotStart 必须带时区' });
    }
    const slotStart = new Date(dto.slotStart);
    if (Number.isNaN(slotStart.getTime())) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'slotStart 格式不合法' });
    }
    const note = (dto.note ?? '').trim();
    if (Array.from(note).length > 100) {
      throw new UnprocessableEntityException({
        code: 'RESERVATION_NOTE_TOO_LONG',
        message: '预约备注不能超过 100 个字符',
      });
    }
    return { slotStart, locationId: dto.locationId, note };
  }

  private async validateCreateInput(
    actor: { id: string },
    listingId: string,
    parsed: ParsedCreate,
    now: Date,
    client: Pick<Prisma.TransactionClient, 'listing' | 'reservation' | 'location' | 'user'>,
    settings: BookingSettings,
  ): Promise<ValidatedCreate> {
    const listing = await client.listing.findUnique({
      where: { id: listingId },
      select: {
        id: true,
        sellerId: true,
        status: true,
        title: true,
        author: true,
        priceCents: true,
        category: true,
      },
    });
    if (!listing) {
      throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
    }
    if (listing.sellerId === actor.id) {
      throw new UnprocessableEntityException({
        code: 'CANNOT_RESERVE_OWN_LISTING',
        message: '不能预约自己发布的书目',
      });
    }
    const active = await client.reservation.findFirst({
      where: { listingId, status: { in: ACTIVE_RESERVATION_STATUSES } },
      select: { id: true },
    });
    if (active) {
      throw new ConflictException({ code: 'RESERVATION_CONFLICT', message: '手慢了，该书已被预约' });
    }
    if (listing.status !== 'ON_SALE') {
      throw new ConflictException({ code: 'LISTING_NOT_AVAILABLE', message: '该书当前不在售，无法预约' });
    }
    const matchedSlot: BookableSlot | undefined = findBookableSlot(
      settings,
      now,
      parsed.slotStart,
      BUSINESS_TIMEZONE,
    );
    if (!matchedSlot) {
      throw new UnprocessableEntityException({
        code: 'SLOT_NOT_BOOKABLE',
        message: '所选预约时段不可约，请刷新可选时段后重试',
      });
    }
    const location = await client.location.findUnique({
      where: { id: parsed.locationId },
      select: { id: true, name: true, enabled: true },
    });
    if (!location || !location.enabled) {
      throw new UnprocessableEntityException({
        code: 'LOCATION_NOT_AVAILABLE',
        message: '预约地点不存在或已停用',
      });
    }
    const seller = await client.user.findUniqueOrThrow({
      where: { id: listing.sellerId },
      select: { nickname: true, avatarKey: true },
    });
    const slotEnd = new Date(matchedSlot.end);
    const confirmationDeadline = new Date(
      Math.min(now.getTime() + settings.pendingTtlHours * 60 * 60 * 1000, parsed.slotStart.getTime()),
    );
    return {
      ...parsed,
      sellerId: listing.sellerId,
      sellerNickname: seller.nickname,
      sellerAvatarKey: seller.avatarKey,
      listingTitle: listing.title,
      listingAuthor: listing.author,
      listingPriceCents: listing.priceCents,
      listingStatus: listing.status,
      listingCategory: listing.category,
      slotEnd,
      locationNameSnapshot: location.name,
      confirmationDeadline,
      settings,
    };
  }

  private async existingIdempotency(
    client: Pick<Prisma.TransactionClient, 'idempotencyRecord'>,
    actorId: string,
    key: string,
    requestHash: string,
    now: Date,
  ): Promise<ReservationCreateResult | null> {
    const existing = await client.idempotencyRecord.findUnique({
      where: { userId_scope_key: { userId: actorId, scope: RESERVATION_CREATE_SCOPE, key } },
    });
    if (!existing || existing.expiresAt.getTime() <= now.getTime()) {
      return null;
    }
    if (existing.requestHash !== requestHash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_CONFLICT',
        message: '相同幂等键不能用于不同的预约请求',
      });
    }
    return existing.responseJson as unknown as ReservationCreateResult;
  }

  async create(
    listingId: string,
    actor: { id: string; openid: string },
    dto: CreateReservationDto,
    idempotencyKey?: string,
  ): Promise<ReservationCreateResult> {
    if (!idempotencyKey) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: '提交预约必须提供 Idempotency-Key 请求头',
      });
    }
    if (!UUID_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException({
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'Idempotency-Key 必须是 UUID',
      });
    }
    const parsed = this.parseCreate(dto);
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          listingId,
          slotStart: parsed.slotStart.toISOString(),
          locationId: parsed.locationId,
          note: parsed.note,
        }),
        'utf8',
      )
      .digest('hex');
    const ttlHours = this.config.get<number>('IDEMPOTENCY_TTL_HOURS') ?? 24;
    const lockKey = `${actor.id}:${RESERVATION_CREATE_SCOPE}:${idempotencyKey}`;
    const lockAndReplay = async (tx: Prisma.TransactionClient): Promise<ReservationCreateResult | null> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const dbNow = await this.dbNow(tx);
      const replay = await this.existingIdempotency(tx, actor.id, idempotencyKey, requestHash, dbNow);
      if (replay) {
        return replay;
      }
      const expired = await tx.idempotencyRecord.findUnique({
        where: { userId_scope_key: { userId: actor.id, scope: RESERVATION_CREATE_SCOPE, key: idempotencyKey } },
        select: { id: true, expiresAt: true },
      });
      if (expired && expired.expiresAt.getTime() <= dbNow.getTime()) {
        // Cleanup may delete the same expired row concurrently; zero affected rows is harmless.
        await tx.idempotencyRecord.deleteMany({ where: { id: expired.id } });
      }
      return null;
    };

    // Short preflight transaction: serialize same-key work, replay, and reject invalid/read-only
    // requests before calling any external provider. No external I/O runs while holding DB locks.
    const preflight = await this.prisma.$transaction(async (tx) => {
      const replay = await lockAndReplay(tx);
      if (replay) {
        return { replay };
      }
      const now = await this.dbNow(tx);
      const settings = await this.catalog.getBookingSettingsWith(tx);
      await this.validateCreateInput(actor, listingId, parsed, now, tx, settings);
      return { replay: null };
    });
    if (preflight.replay) {
      return preflight.replay;
    }

    if (parsed.note) {
      try {
        // External content-safety call stays outside Prisma's short interactive transaction.
        await this.contentSecurity.checkText({
          scene: 'reservation_note',
          openid: actor.openid,
          text: parsed.note,
        });
      } catch {
        // A same-key winner may have committed while the provider was failing; replay wins over 503.
        const replay = await this.prisma.$transaction((tx) => lockAndReplay(tx));
        if (replay) {
          return replay;
        }
        throw new ServiceUnavailableException({
          code: 'CONTENT_SECURITY_UNAVAILABLE',
          message: '内容安全服务暂时不可用，请稍后重试',
        });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const replay = await lockAndReplay(tx);
      if (replay) {
        return replay;
      }
      // Revalidate against the locked listing and server clock after external detection.
      await tx.$queryRaw`SELECT id FROM listings WHERE id = ${listingId}::uuid FOR UPDATE`;
      const dbNow = await this.dbNow(tx);
      const lockedSettings = await this.catalog.getBookingSettingsWith(tx);
      const valid = await this.validateCreateInput(actor, listingId, parsed, dbNow, tx, lockedSettings);
      const reservation = await tx.reservation.create({
        data: {
          listingId,
          buyerId: actor.id,
          sellerId: valid.sellerId,
          slotStart: parsed.slotStart,
          slotEnd: valid.slotEnd,
          locationId: parsed.locationId,
          locationNameSnapshot: valid.locationNameSnapshot,
          note: parsed.note,
          status: 'PENDING_CONFIRMATION',
          confirmationDeadline: valid.confirmationDeadline,
          createdAt: dbNow,
        },
      });
      await tx.listing.update({ where: { id: listingId }, data: { status: 'RESERVATION_PENDING' } });
      const conversationId = await this.conversations.ensureConversationForReservation(tx, {
        listingId,
        buyerId: actor.id,
        sellerId: valid.sellerId,
      });
      const cardSnapshot = {
        slotStart: parsed.slotStart.toISOString(),
        slotEnd: valid.slotEnd.toISOString(),
        locationName: valid.locationNameSnapshot,
        note: parsed.note,
        status: 'PENDING_CONFIRMATION',
      };
      const preview = Array.from(
        `预约卡片 · ${valid.locationNameSnapshot} · ${formatShanghaiDateTime(parsed.slotStart)}`,
      )
        .slice(0, 80)
        .join('');
      const card = await this.conversations.appendReservationCard(tx, {
        conversationId,
        actorUserId: actor.id,
        reservationId: reservation.id,
        cardSnapshot: cardSnapshot as unknown as Prisma.InputJsonValue,
        preview,
      });
      const view = await this.getReservationViewWith(tx, reservation.id, actor.id, dbNow);
      if (!view) {
        throw new Error('Created reservation view was not found');
      }
      await this.audit.record(
        {
          actorType: 'USER',
          actorId: actor.id,
          action: 'RESERVATION_CREATED',
          targetType: 'RESERVATION',
          targetId: reservation.id,
          metadata: { listingId, conversationId, slotStart: parsed.slotStart.toISOString() },
        },
        tx,
      );
      const response: ReservationCreateResult = {
        data: { reservation: view, conversationId, cardEntryId: card.id.toString() },
      };
      await tx.idempotencyRecord.create({
        data: {
          userId: actor.id,
          scope: RESERVATION_CREATE_SCOPE,
          key: idempotencyKey,
          requestHash,
          responseStatus: 201,
          responseJson: response as unknown as Prisma.InputJsonValue,
          createdAt: dbNow,
          expiresAt: new Date(dbNow.getTime() + ttlHours * 60 * 60 * 1000),
        },
      });
      return response;
    }, { maxWait: 10_000, timeout: 15_000 });
  }

  private roleFor(reservation: { buyerId: string; sellerId: string }, actorId: string): ActorRole | null {
    if (reservation.buyerId === actorId) return 'buyer';
    if (reservation.sellerId === actorId) return 'seller';
    return null;
  }

  private canActOnStored(
    action: ReservationAction,
    role: ActorRole,
    status: ReservationStatus,
  ): boolean {
    switch (action) {
      case 'accept':
      case 'reject':
        return role === 'seller' && status === 'PENDING_CONFIRMATION';
      case 'cancel':
        return (
          (status === 'PENDING_CONFIRMATION' && role === 'buyer') ||
          (status === 'CONFIRMED' && (role === 'buyer' || role === 'seller'))
        );
      case 'complete':
        return role === 'seller' && status === 'CONFIRMED';
    }
  }

  private async conflictWithLatest(id: string, viewerId: string, message: string): Promise<never> {
    const latest = await this.getReservationView(id, viewerId, await this.dbNow());
    throw new ConflictException({
      code: 'INVALID_STATE_TRANSITION',
      message,
      details: {
        latestStatus: latest.status,
        listingStatus: latest.listing.status,
        reservation: latest,
      },
    });
  }

  async act(
    action: ReservationAction,
    id: string,
    actor: { id: string; openid: string },
    reasonInput?: string,
  ): Promise<{ data: ReservationView }> {
    const allowedReason = action === 'reject' || action === 'cancel';
    const reason = allowedReason ? (reasonInput ?? '').trim() : '';
    if (Array.from(reason).length > 100) {
      throw new UnprocessableEntityException({
        code: 'REASON_TOO_LONG',
        message: '原因不能超过 100 个字符',
      });
    }
    const preflight = await this.prisma.reservation.findUnique({
      where: { id },
      select: {
        id: true,
        listingId: true,
        buyerId: true,
        sellerId: true,
        status: true,
        confirmationDeadline: true,
      },
    });
    if (!preflight) {
      throw new NotFoundException({ code: 'RESERVATION_NOT_FOUND', message: '预约不存在或不可查看' });
    }
    const preRole = this.roleFor(preflight, actor.id);
    if (!preRole) {
      throw new NotFoundException({ code: 'RESERVATION_NOT_FOUND', message: '预约不存在或不可查看' });
    }
    if (!this.canActOnStored(action, preRole, preflight.status)) {
      await this.conflictWithLatest(id, actor.id, '当前预约状态不允许此操作');
    }
    if (reason) {
      try {
        await this.contentSecurity.checkText({
          scene: 'reservation_reason',
          openid: actor.openid,
          text: reason,
        });
      } catch {
        throw new ServiceUnavailableException({
          code: 'CONTENT_SECURITY_UNAVAILABLE',
          message: '内容安全服务暂时不可用，请稍后重试',
        });
      }
    }
    const outcome = await this.prisma.$transaction(
      async (tx): Promise<{ conflict: ReservationView; message: string } | { view: ReservationView }> => {
      const listingRows = await tx.$queryRaw<Array<{ status: ListingStatus }>>`
        SELECT status FROM listings WHERE id = ${preflight.listingId}::uuid FOR UPDATE
      `;
      const reservationRows = await tx.$queryRaw<
        Array<{
          id: string;
          listingId: string;
          buyerId: string;
          sellerId: string;
          status: ReservationStatus;
          confirmationDeadline: Date;
          respondedAt: Date | null;
        }>
      >`
        SELECT id, listing_id AS "listingId", buyer_id AS "buyerId", seller_id AS "sellerId",
               status, confirmation_deadline AS "confirmationDeadline", responded_at AS "respondedAt"
        FROM reservations WHERE id = ${id}::uuid FOR UPDATE
      `;
      const reservation = reservationRows[0];
      if (!reservation) {
        throw new NotFoundException({ code: 'RESERVATION_NOT_FOUND', message: '预约不存在或不可查看' });
      }
      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`
        SELECT date_trunc('milliseconds', clock_timestamp()) AS now
      `;
      const now = nowRows[0].now;
      const role = this.roleFor(reservation, actor.id);
      if (!role) {
        throw new NotFoundException({ code: 'RESERVATION_NOT_FOUND', message: '预约不存在或不可查看' });
      }
      if (
        reservation.status === 'PENDING_CONFIRMATION' &&
        now.getTime() >= reservation.confirmationDeadline.getTime()
      ) {
        await tx.reservation.update({ where: { id }, data: { status: 'EXPIRED' } });
        if (listingRows[0]?.status === 'RESERVATION_PENDING') {
          await tx.listing.update({ where: { id: reservation.listingId }, data: { status: 'ON_SALE' } });
        }
        await this.audit.record(
          {
            actorType: 'SYSTEM',
            action: 'RESERVATION_EXPIRED',
            targetType: 'RESERVATION',
            targetId: id,
            metadata: { listingId: reservation.listingId, normalizedByAction: action },
          },
          tx,
        );
        const latest = await this.getReservationViewWith(tx, id, actor.id, now);
        return { conflict: latest!, message: '预约确认已超时，申请已失效' };
      }
      if (!this.canActOnStored(action, role, reservation.status)) {
        const latest = await this.getReservationViewWith(tx, id, actor.id, now);
        return { conflict: latest!, message: '当前预约状态不允许此操作' };
      }
      const listingStatus = listingRows[0]?.status;
      if (action === 'accept') {
        if (listingStatus !== 'RESERVATION_PENDING') {
          const latest = await this.getReservationViewWith(tx, id, actor.id, now);
          return { conflict: latest!, message: '书目状态已变化，无法接受预约' };
        }
        await tx.reservation.update({
          where: { id },
          data: { status: 'CONFIRMED', respondedAt: now },
        });
        await tx.listing.update({ where: { id: reservation.listingId }, data: { status: 'RESERVED' } });
      } else if (action === 'reject') {
        if (listingStatus !== 'RESERVATION_PENDING') {
          const latest = await this.getReservationViewWith(tx, id, actor.id, now);
          return { conflict: latest!, message: '书目状态已变化，无法拒绝预约' };
        }
        await tx.reservation.update({
          where: { id },
          data: { status: 'REJECTED', respondedAt: now, rejectReason: reason },
        });
        await tx.listing.update({ where: { id: reservation.listingId }, data: { status: 'ON_SALE' } });
      } else if (action === 'complete') {
        if (listingStatus !== 'RESERVED') {
          const latest = await this.getReservationViewWith(tx, id, actor.id, now);
          return { conflict: latest!, message: '书目状态已变化，无法完成预约' };
        }
        await tx.reservation.update({
          where: { id },
          data: { status: 'COMPLETED', completedAt: now },
        });
        await tx.listing.update({ where: { id: reservation.listingId }, data: { status: 'SOLD' } });
      } else {
        if (listingStatus !== 'RESERVATION_PENDING' && listingStatus !== 'RESERVED') {
          const latest = await this.getReservationViewWith(tx, id, actor.id, now);
          return { conflict: latest!, message: '书目状态已变化，无法取消预约' };
        }
        const cancelledBy: ReservationCancelActor = role === 'buyer' ? 'BUYER' : 'SELLER';
        await tx.reservation.update({
          where: { id },
          data: { status: 'CANCELLED', cancelledAt: now, cancelledBy, cancelReason: reason },
        });
        await tx.listing.update({ where: { id: reservation.listingId }, data: { status: 'ON_SALE' } });
      }
      await this.audit.record(
        {
          actorType: 'USER',
          actorId: actor.id,
          action: (
            {
              accept: 'RESERVATION_ACCEPTED',
              reject: 'RESERVATION_REJECTED',
              cancel: 'RESERVATION_CANCELLED',
              complete: 'RESERVATION_COMPLETED',
            } as const
          )[action],
          targetType: 'RESERVATION',
          targetId: id,
          metadata: { listingId: reservation.listingId, role, ...(reason ? { reason } : {}) },
        },
        tx,
      );
      return { view: (await this.getReservationViewWith(tx, id, actor.id, now))! };
      },
    );
    if ('conflict' in outcome) {
      throw new ConflictException({
        code: 'INVALID_STATE_TRANSITION',
        message: outcome.message,
        details: {
          latestStatus: outcome.conflict.status,
          listingStatus: outcome.conflict.listing.status,
          reservation: outcome.conflict,
        },
      });
    }
    return { data: outcome.view };
  }

  async accept(id: string, actor: { id: string; openid: string }) {
    return this.act('accept', id, actor);
  }

  async reject(id: string, actor: { id: string; openid: string }, reason?: string) {
    return this.act('reject', id, actor, reason);
  }

  async cancel(id: string, actor: { id: string; openid: string }, reason?: string) {
    return this.act('cancel', id, actor, reason);
  }

  async complete(id: string, actor: { id: string; openid: string }) {
    return this.act('complete', id, actor);
  }

  private async expireOne(id: string, listingId: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM listings WHERE id = ${listingId}::uuid FOR UPDATE`;
      const reservations = await tx.$queryRaw<
        Array<{
          id: string;
          listingId: string;
          buyerId: string;
          sellerId: string;
          status: ReservationStatus;
          confirmationDeadline: Date;
        }>
      >`
        SELECT id, listing_id AS "listingId", buyer_id AS "buyerId", seller_id AS "sellerId",
               status, confirmation_deadline AS "confirmationDeadline"
        FROM reservations WHERE id = ${id}::uuid FOR UPDATE
      `;
      const reservation = reservations[0];
      if (
        !reservation ||
        reservation.listingId !== listingId ||
        reservation.status !== 'PENDING_CONFIRMATION' ||
        reservation.confirmationDeadline.getTime() > now.getTime()
      ) {
        return false;
      }
      const listings = await tx.$queryRaw<Array<{ status: ListingStatus }>>`
        SELECT status FROM listings WHERE id = ${listingId}::uuid
      `;
      if (listings[0]?.status !== 'RESERVATION_PENDING') {
        return false;
      }
      const active = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM reservations
        WHERE listing_id = ${listingId}::uuid
          AND status IN ('PENDING_CONFIRMATION', 'CONFIRMED')
      `;
      if (active.length !== 1 || active[0].id !== id) {
        return false;
      }
      await tx.reservation.update({ where: { id }, data: { status: 'EXPIRED' } });
      await tx.listing.update({ where: { id: listingId }, data: { status: 'ON_SALE' } });
      await this.audit.record(
        {
          actorType: 'SYSTEM',
          action: 'RESERVATION_EXPIRED',
          targetType: 'RESERVATION',
          targetId: id,
          metadata: { listingId, buyerId: reservation.buyerId, sellerId: reservation.sellerId },
        },
        tx,
      );
      return true;
    });
  }

  async runExpiryOnce(
    nowOverride?: Date,
    batchSize = 50,
  ): Promise<{ acquired: boolean; candidates: number; expired: number; failed: number }> {
    return this.prisma.$transaction(
      async (lockTx) => {
        const locks = await lockTx.$queryRaw<Array<{ acquired: boolean }>>`
          SELECT pg_try_advisory_xact_lock(${EXPIRY_LOCK_KEY}::bigint) AS acquired
        `;
        if (!locks[0]?.acquired) {
          return { acquired: false, candidates: 0, expired: 0, failed: 0 };
        }
        const now = nowOverride ?? (await this.dbNow(lockTx));
        const candidates = await lockTx.$queryRaw<Array<{ id: string; listingId: string }>>`
          SELECT id, listing_id AS "listingId"
          FROM reservations
          WHERE status = 'PENDING_CONFIRMATION'
            AND confirmation_deadline <= ${now}
          ORDER BY confirmation_deadline ASC, id ASC
          LIMIT ${batchSize}
        `;
        let expired = 0;
        let failed = 0;
        for (const candidate of candidates) {
          try {
            if (await this.expireOne(candidate.id, candidate.listingId, now)) {
              expired += 1;
            }
          } catch (error) {
            failed += 1;
            this.logger.error(
              `Failed to expire reservation ${candidate.id}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        return { acquired: true, candidates: candidates.length, expired, failed };
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
  }

  async runIdempotencyCleanupOnce(
    nowOverride?: Date,
    batchSize = 500,
    maxBatches = 100,
  ): Promise<{ deleted: number; batches: number }> {
    const now = nowOverride ?? (await this.dbNow());
    let deleted = 0;
    let batches = 0;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const count = await this.prisma.$executeRaw`
        DELETE FROM idempotency_records
        WHERE id IN (
          SELECT id FROM idempotency_records
          WHERE expires_at <= ${now}
          ORDER BY expires_at ASC
          LIMIT ${batchSize}
        )
      `;
      deleted += count;
      if (count > 0) {
        batches += 1;
      }
      if (count < batchSize) {
        break;
      }
    }
    return { deleted, batches };
  }
}
