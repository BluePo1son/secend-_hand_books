import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ConversationEntry,
  ConversationEntryKind,
  ListingCategory,
  ListingCoverSource,
  ListingStatus,
  Prisma,
} from '@prisma/client';
import { decodeTimeIdCursor, encodeTimeIdCursor } from '../common/cursor';
import {
  CONTENT_SECURITY_PROVIDER,
  ContentSecurityProvider,
} from '../integrations/content-security/content-security.port';
import { coverPlaceholderFor } from '../listings/listing-cover';
import { PrismaService } from '../prisma/prisma.service';
import { ListConversationsDto } from './dto/list-conversations.dto';
import { ListEntriesDto } from './dto/list-entries.dto';
import { MarkReadDto } from './dto/mark-read.dto';
import { SendMessageDto } from './dto/send-message.dto';

const SENDABLE_STATUSES: ReadonlySet<ListingStatus> = new Set([
  'ON_SALE',
  'RESERVATION_PENDING',
  'RESERVED',
]);

const PREVIEW_CODE_POINTS = 80;
const MAX_BIGINT = 9223372036854775807n;

interface ConversationRow {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  lastEntryId: bigint | null;
  lastEntryAt: Date | null;
  lastEntryKind: ConversationEntryKind | null;
  lastEntryPreview: string | null;
  unreadCount: number;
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
}

export interface ConversationView {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  isDraft: boolean;
  lastEntryId: string | null;
  lastEntryAt: string | null;
  lastEntryKind: ConversationEntryKind | null;
  lastEntryPreview: string | null;
  unreadCount: number;
  listing: {
    id: string;
    title: string;
    author: string;
    priceCents: number;
    status: ListingStatus;
    category: ListingCategory;
    coverPlaceholder: string;
    coverSource: ListingCoverSource;
    coverImageKey: string | null;
  };
  counterpart: {
    id: string;
    nickname: string;
    avatarKey: string;
  };
}

export interface ConversationEntryView {
  id: string;
  kind: ConversationEntryKind;
  actorUserId: string;
  body: string | null;
  clientMessageId: string | null;
  reservationId: string | null;
  cardSnapshot: Prisma.JsonValue | null;
  createdAt: string;
}

function toEntryView(entry: ConversationEntry): ConversationEntryView {
  return {
    id: entry.id.toString(),
    kind: entry.kind,
    actorUserId: entry.actorUserId,
    body: entry.body,
    clientMessageId: entry.clientMessageId,
    reservationId: entry.reservationId,
    cardSnapshot: entry.cardSnapshot,
    createdAt: entry.createdAt.toISOString(),
  };
}

function previewText(body: string): string {
  const singleLine = body.replace(/\s+/gu, ' ').trim();
  return Array.from(singleLine).slice(0, PREVIEW_CODE_POINTS).join('');
}

@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONTENT_SECURITY_PROVIDER) private readonly contentSecurity: ContentSecurityProvider,
  ) {}

  /** Locks the listing row without judging readiness; callers check idempotent replay before read-only state. */
  private async lockListingStatus(
    tx: Prisma.TransactionClient,
    listingId: string,
  ): Promise<ListingStatus | undefined> {
    const rows = await tx.$queryRaw<Array<{ status: ListingStatus }>>`
      SELECT status FROM listings WHERE id = ${listingId}::uuid FOR UPDATE
    `;
    return rows[0]?.status;
  }

  private assertListingSendable(status: ListingStatus | undefined): asserts status is ListingStatus {
    if (!status || !SENDABLE_STATUSES.has(status)) {
      throw new ConflictException({
        code: 'CONVERSATION_READ_ONLY',
        message: '该书已不在售，无法继续发送消息',
      });
    }
  }

  private decodeCursor(cursor?: string) {
    if (!cursor) {
      return undefined;
    }
    try {
      return decodeTimeIdCursor(cursor);
    } catch {
      throw new BadRequestException({ code: 'INVALID_CURSOR', message: '分页游标无效' });
    }
  }

  /** Caller must already hold the listings row lock (listings → conversations order). */
  async ensureConversationForReservation(
    tx: Prisma.TransactionClient,
    params: { listingId: string; buyerId: string; sellerId: string },
  ): Promise<string> {
    const existing = await tx.conversation.findUnique({
      where: { listingId_buyerId: { listingId: params.listingId, buyerId: params.buyerId } },
      select: { id: true },
    });
    if (existing) {
      await tx.conversationParticipant.upsert({
        where: { conversationId_userId: { conversationId: existing.id, userId: params.buyerId } },
        update: {},
        create: { conversationId: existing.id, userId: params.buyerId, role: 'BUYER' },
      });
      await tx.conversationParticipant.upsert({
        where: { conversationId_userId: { conversationId: existing.id, userId: params.sellerId } },
        update: {},
        create: { conversationId: existing.id, userId: params.sellerId, role: 'SELLER' },
      });
      return existing.id;
    }
    const created = await tx.conversation.create({
      data: {
        listingId: params.listingId,
        buyerId: params.buyerId,
        sellerId: params.sellerId,
        participants: {
          create: [
            { userId: params.buyerId, role: 'BUYER' },
            { userId: params.sellerId, role: 'SELLER' },
          ],
        },
      },
      select: { id: true },
    });
    return created.id;
  }

  private async nextEntryTimestamp(
    tx: Prisma.TransactionClient,
    conversationId: string,
  ): Promise<Date> {
    const timestampRows = await tx.$queryRaw<Array<{ entryAt: Date }>>`
      SELECT date_trunc(
        'milliseconds',
        GREATEST(
          clock_timestamp(),
          COALESCE(c.last_entry_at + interval '1 millisecond', clock_timestamp())
        )
      ) AS "entryAt"
      FROM conversations c
      WHERE c.id = ${conversationId}::uuid
    `;
    return timestampRows[0].entryAt;
  }

  /**
   * Appends the single server-generated RESERVATION_CARD inside the reservation transaction.
   * Caller already holds listings lock; this method locks the conversation before append.
   */
  async appendReservationCard(
    tx: Prisma.TransactionClient,
    params: {
      conversationId: string;
      actorUserId: string;
      reservationId: string;
      cardSnapshot: Prisma.InputJsonValue;
      preview: string;
    },
  ): Promise<ConversationEntry> {
    await tx.$queryRaw`SELECT id FROM conversations WHERE id = ${params.conversationId}::uuid FOR UPDATE`;
    const existing = await tx.conversationEntry.findUnique({
      where: { reservationId: params.reservationId },
    });
    if (existing) {
      return existing;
    }
    const entryAt = await this.nextEntryTimestamp(tx, params.conversationId);
    const entry = await tx.conversationEntry.create({
      data: {
        conversationId: params.conversationId,
        kind: 'RESERVATION_CARD',
        actorUserId: params.actorUserId,
        reservationId: params.reservationId,
        cardSnapshot: params.cardSnapshot,
        createdAt: entryAt,
      },
    });
    await tx.conversation.update({
      where: { id: params.conversationId },
      data: {
        lastEntryId: entry.id,
        lastEntryAt: entry.createdAt,
        lastEntryKind: 'RESERVATION_CARD',
        lastEntryPreview: params.preview,
      },
    });
    return entry;
  }

  private toConversationView(row: ConversationRow): ConversationView {
    return {
      id: row.id,
      listingId: row.listingId,
      buyerId: row.buyerId,
      sellerId: row.sellerId,
      isDraft: row.lastEntryId === null,
      lastEntryId: row.lastEntryId?.toString() ?? null,
      lastEntryAt: row.lastEntryAt?.toISOString() ?? null,
      lastEntryKind: row.lastEntryKind,
      lastEntryPreview: row.lastEntryPreview,
      unreadCount: row.unreadCount,
      listing: {
        id: row.listingId,
        title: row.listingTitle,
        author: row.listingAuthor,
        priceCents: row.listingPriceCents,
        status: row.listingStatus,
        category: row.listingCategory,
        coverPlaceholder: coverPlaceholderFor(row.listingCategory),
        coverSource: row.listingCoverSource,
        coverImageKey: row.listingCoverImageKey,
      },
      counterpart: {
        id: row.counterpartId,
        nickname: row.counterpartNickname,
        avatarKey: row.counterpartAvatarKey,
      },
    };
  }

  private async getConversationView(
    conversationId: string,
    userId: string,
  ): Promise<ConversationView | null> {
    const rows = await this.prisma.$queryRaw<ConversationRow[]>`
      SELECT c.id, c.listing_id AS "listingId", c.buyer_id AS "buyerId", c.seller_id AS "sellerId",
             c.last_entry_id AS "lastEntryId", c.last_entry_at AS "lastEntryAt",
             c.last_entry_kind AS "lastEntryKind", c.last_entry_preview AS "lastEntryPreview",
             COALESCE(u.unread_count, 0)::int AS "unreadCount",
             l.title AS "listingTitle", l.author AS "listingAuthor", l.price_cents AS "listingPriceCents",
             l.status AS "listingStatus", l.category AS "listingCategory",
             l.cover_source AS "listingCoverSource", l.cover_image_key AS "listingCoverImageKey",
             other.id AS "counterpartId", other.nickname AS "counterpartNickname",
             other.avatar_key AS "counterpartAvatarKey"
      FROM conversation_participants p
      JOIN conversations c ON c.id = p.conversation_id
      JOIN listings l ON l.id = c.listing_id
      JOIN users other ON other.id = CASE WHEN c.buyer_id = p.user_id THEN c.seller_id ELSE c.buyer_id END
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS unread_count
        FROM conversation_entries e
        WHERE e.conversation_id = c.id
          AND e.id > p.last_read_entry_id
          AND e.actor_user_id <> p.user_id
      ) u ON true
      WHERE p.conversation_id = ${conversationId}::uuid
        AND p.user_id = ${userId}::uuid
      LIMIT 1
    `;
    return rows[0] ? this.toConversationView(rows[0]) : null;
  }

  private async requireConversationView(conversationId: string, userId: string): Promise<ConversationView> {
    const view = await this.getConversationView(conversationId, userId);
    if (!view) {
      throw new NotFoundException({
        code: 'CONVERSATION_NOT_FOUND',
        message: '会话不存在或不可查看',
      });
    }
    return view;
  }

  async openDraft(listingId: string, actor: { id: string }): Promise<ConversationView> {
    const conversationId = await this.prisma.$transaction(async (tx) => {
      const listingRows = await tx.$queryRaw<Array<{ id: string; sellerId: string; status: ListingStatus }>>`
        SELECT id, seller_id AS "sellerId", status
        FROM listings
        WHERE id = ${listingId}::uuid
        FOR UPDATE
      `;
      const listing = listingRows[0];
      if (!listing) {
        throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
      }
      if (listing.sellerId === actor.id) {
        throw new ForbiddenException({
          code: 'CANNOT_CONTACT_OWN_LISTING',
          message: '不能给自己的书目发起咨询',
        });
      }
      if (listing.status !== 'ON_SALE') {
        throw new ConflictException({
          code: 'LISTING_NOT_AVAILABLE',
          message: '当前书目不在售，无法发起咨询',
        });
      }
      const existing = await tx.conversation.findUnique({
        where: { listingId_buyerId: { listingId, buyerId: actor.id } },
        select: { id: true },
      });
      if (existing) {
        await tx.conversationParticipant.upsert({
          where: { conversationId_userId: { conversationId: existing.id, userId: actor.id } },
          update: {},
          create: { conversationId: existing.id, userId: actor.id, role: 'BUYER' },
        });
        await tx.conversationParticipant.upsert({
          where: { conversationId_userId: { conversationId: existing.id, userId: listing.sellerId } },
          update: {},
          create: { conversationId: existing.id, userId: listing.sellerId, role: 'SELLER' },
        });
        return existing.id;
      }
      const created = await tx.conversation.create({
        data: {
          listingId,
          buyerId: actor.id,
          sellerId: listing.sellerId,
          participants: {
            create: [
              { userId: actor.id, role: 'BUYER' },
              { userId: listing.sellerId, role: 'SELLER' },
            ],
          },
        },
        select: { id: true },
      });
      return created.id;
    });
    return this.requireConversationView(conversationId, actor.id);
  }

  async listForUser(
    userId: string,
    query: ListConversationsDto,
  ): Promise<{ items: ConversationView[]; nextCursor: string | null; totalUnread: number }> {
    const limit = query.limit ?? 20;
    const cursor = this.decodeCursor(query.cursor);
    const cursorFilter = cursor
      ? Prisma.sql`AND (c.last_entry_at, c.id) < (${cursor.at}::timestamptz, ${cursor.id}::uuid)`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<ConversationRow[]>(Prisma.sql`
      WITH page AS (
        SELECT c.id, c.listing_id, c.buyer_id, c.seller_id,
               c.last_entry_id, c.last_entry_at, c.last_entry_kind, c.last_entry_preview,
               p.last_read_entry_id, p.user_id AS viewer_id,
               COALESCE(u.unread_count, 0)::int AS unread_count
        FROM conversation_participants p
        JOIN conversations c ON c.id = p.conversation_id
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS unread_count
          FROM conversation_entries e
          WHERE e.conversation_id = c.id
            AND e.id > p.last_read_entry_id
            AND e.actor_user_id <> p.user_id
        ) u ON true
        WHERE p.user_id = ${userId}::uuid
          AND c.last_entry_id IS NOT NULL
          ${cursorFilter}
        ORDER BY c.last_entry_at DESC, c.id DESC
        LIMIT ${limit + 1}
      )
      SELECT page.id, page.listing_id AS "listingId", page.buyer_id AS "buyerId", page.seller_id AS "sellerId",
             page.last_entry_id AS "lastEntryId", page.last_entry_at AS "lastEntryAt",
             page.last_entry_kind AS "lastEntryKind", page.last_entry_preview AS "lastEntryPreview",
             page.unread_count AS "unreadCount",
             l.title AS "listingTitle", l.author AS "listingAuthor", l.price_cents AS "listingPriceCents",
             l.status AS "listingStatus", l.category AS "listingCategory",
             l.cover_source AS "listingCoverSource", l.cover_image_key AS "listingCoverImageKey",
             other.id AS "counterpartId", other.nickname AS "counterpartNickname",
             other.avatar_key AS "counterpartAvatarKey"
      FROM page
      JOIN listings l ON l.id = page.listing_id
      JOIN users other ON other.id = CASE WHEN page.buyer_id = page.viewer_id THEN page.seller_id ELSE page.buyer_id END
      ORDER BY page.last_entry_at DESC, page.id DESC
    `);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const totalRows = await this.prisma.$queryRaw<Array<{ totalUnread: number }>>`
      SELECT COALESCE(SUM(u.unread_count), 0)::int AS "totalUnread"
      FROM conversation_participants p
      JOIN conversations c ON c.id = p.conversation_id
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS unread_count
        FROM conversation_entries e
        WHERE e.conversation_id = c.id
          AND e.id > p.last_read_entry_id
          AND e.actor_user_id <> p.user_id
      ) u ON true
      WHERE p.user_id = ${userId}::uuid
        AND c.last_entry_id IS NOT NULL
    `;
    return {
      items: page.map((row) => this.toConversationView(row)),
      nextCursor:
        hasMore && last?.lastEntryAt
          ? encodeTimeIdCursor({ at: last.lastEntryAt, id: last.id })
          : null,
      totalUnread: totalRows[0]?.totalUnread ?? 0,
    };
  }

  async listEntries(
    conversationId: string,
    userId: string,
    query: ListEntriesDto,
  ): Promise<{
    items: ConversationEntryView[];
    nextAfterId: string | null;
    hasMore: boolean;
    conversation: ConversationView;
  }> {
    const conversation = await this.requireConversationView(conversationId, userId);
    const afterId = query.afterId ? BigInt(query.afterId) : 0n;
    if (afterId > MAX_BIGINT) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'afterId 超出范围' });
    }
    const limit = query.limit ?? 50;
    const rows = await this.prisma.conversationEntry.findMany({
      where: { conversationId, id: { gt: afterId } },
      orderBy: { id: 'asc' },
      take: limit + 1,
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(toEntryView),
      nextAfterId: last ? last.id.toString() : null,
      hasMore,
      conversation,
    };
  }

  async sendText(
    conversationId: string,
    actor: { id: string; openid: string },
    dto: SendMessageDto,
  ): Promise<ConversationEntryView> {
    const text = dto.body.trim();
    const length = Array.from(text).length;
    if (length < 1 || length > 500) {
      throw new BadRequestException({
        code: 'MESSAGE_LENGTH_INVALID',
        message: '消息去除首尾空白后须为 1–500 个字符',
      });
    }
    const clientMessageId = dto.clientMessageId.trim();
    const clientMessageIdLength = Array.from(clientMessageId).length;
    if (clientMessageIdLength < 1 || clientMessageIdLength > 100) {
      throw new BadRequestException({
        code: 'MESSAGE_LENGTH_INVALID',
        message: 'clientMessageId 长度须为 1–100 个字符',
      });
    }
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { id: true, listingId: true },
    });
    if (!conversation) {
      throw new NotFoundException({ code: 'CONVERSATION_NOT_FOUND', message: '会话不存在或不可查看' });
    }
    const participant = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId: actor.id } },
      select: { userId: true },
    });
    if (!participant) {
      throw new NotFoundException({ code: 'CONVERSATION_NOT_FOUND', message: '会话不存在或不可查看' });
    }
    const existing = await this.prisma.conversationEntry.findUnique({
      where: {
        conversationId_actorUserId_clientMessageId: {
          conversationId,
          actorUserId: actor.id,
          clientMessageId,
        },
      },
    });
    if (existing) {
      return toEntryView(existing);
    }
    // Permanent idempotency wins over read-only state and content-safety failures:
    // an already committed entry must replay even if the listing was delisted meanwhile.
    // This preflight uses the same listing-first lock order as the write transaction below.
    const preflight = await this.prisma.$transaction(async (tx) => {
      const status = await this.lockListingStatus(tx, conversation.listingId);
      const duplicate = await tx.conversationEntry.findUnique({
        where: {
          conversationId_actorUserId_clientMessageId: {
            conversationId,
            actorUserId: actor.id,
            clientMessageId,
          },
        },
      });
      return { status, duplicate };
    });
    if (preflight.duplicate) {
      return toEntryView(preflight.duplicate);
    }
    this.assertListingSendable(preflight.status);
    try {
      await this.contentSecurity.checkText({ scene: 'message', openid: actor.openid, text });
    } catch {
      const replay = await this.prisma.$transaction(async (tx) => {
        const status = await this.lockListingStatus(tx, conversation.listingId);
        const duplicate = await tx.conversationEntry.findUnique({
          where: {
            conversationId_actorUserId_clientMessageId: {
              conversationId,
              actorUserId: actor.id,
              clientMessageId,
            },
          },
        });
        if (duplicate) {
          return duplicate;
        }
        // If no same-key entry committed during detection, read-only state wins over the outage.
        this.assertListingSendable(status);
        return null;
      });
      if (replay) {
        return toEntryView(replay);
      }
      throw new ServiceUnavailableException({
        code: 'CONTENT_SECURITY_UNAVAILABLE',
        message: '内容安全服务暂时不可用，请稍后重试',
      });
    }
    return this.prisma.$transaction(async (tx) => {
      const status = await this.lockListingStatus(tx, conversation.listingId);
      await tx.$queryRaw`SELECT id FROM conversations WHERE id = ${conversationId}::uuid FOR UPDATE`;
      const duplicate = await tx.conversationEntry.findUnique({
        where: {
          conversationId_actorUserId_clientMessageId: {
            conversationId,
            actorUserId: actor.id,
            clientMessageId,
          },
        },
      });
      if (duplicate) {
        return toEntryView(duplicate);
      }
      this.assertListingSendable(status);
      const entryAt = await this.nextEntryTimestamp(tx, conversationId);
      const entry = await tx.conversationEntry.create({
        data: {
          conversationId,
          kind: 'TEXT',
          actorUserId: actor.id,
          body: text,
          clientMessageId,
          createdAt: entryAt,
        },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          lastEntryId: entry.id,
          lastEntryAt: entry.createdAt,
          lastEntryKind: 'TEXT',
          lastEntryPreview: previewText(text),
        },
      });
      return toEntryView(entry);
    });
  }

  async markRead(
    conversationId: string,
    userId: string,
    dto: MarkReadDto,
  ): Promise<{ conversationId: string; lastReadEntryId: string; unreadCount: number }> {
    const participant = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { userId: true },
    });
    if (!participant) {
      throw new NotFoundException({ code: 'CONVERSATION_NOT_FOUND', message: '会话不存在或不可查看' });
    }
    const target = BigInt(dto.lastReadEntryId);
    if (target > MAX_BIGINT) {
      throw new UnprocessableEntityException({
        code: 'INVALID_READ_CURSOR',
        message: '已读游标超出范围',
      });
    }
    if (target > 0n) {
      const entry = await this.prisma.conversationEntry.findFirst({
        where: { id: target, conversationId },
        select: { id: true },
      });
      if (!entry) {
        throw new UnprocessableEntityException({
          code: 'INVALID_READ_CURSOR',
          message: '已读游标不属于当前会话',
        });
      }
    }
    await this.prisma.$executeRaw`
      UPDATE conversation_participants
      SET last_read_entry_id = GREATEST(last_read_entry_id, ${target}::bigint)
      WHERE conversation_id = ${conversationId}::uuid AND user_id = ${userId}::uuid
    `;
    const updated = await this.prisma.conversationParticipant.findUniqueOrThrow({
      where: { conversationId_userId: { conversationId, userId } },
      select: { lastReadEntryId: true },
    });
    const unreadCount = await this.prisma.conversationEntry.count({
      where: {
        conversationId,
        id: { gt: updated.lastReadEntryId },
        actorUserId: { not: userId },
      },
    });
    return {
      conversationId,
      lastReadEntryId: updated.lastReadEntryId.toString(),
      unreadCount,
    };
  }
}
