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
  BookCondition,
  ListingCategory,
  ListingCoverSource,
  ListingStatus,
  Prisma,
  User,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { decodeTimeIdCursor, encodeTimeIdCursor } from '../common/cursor';
import {
  CONTENT_SECURITY_PROVIDER,
  ContentSecurityProvider,
} from '../integrations/content-security/content-security.port';
import { PrismaService } from '../prisma/prisma.service';
import { CreateListingDto } from './dto/create-listing.dto';
import { ListListingsDto, MyListingsQueryDto } from './dto/list-listings.dto';
import { SearchListingsDto } from './dto/search-listings.dto';
import { UpdateListingDto } from './dto/update-listing.dto';
import { ListingImagesService } from './listing-images.service';
import { coverPlaceholderFor } from './listing-cover';
import { escapeLikePattern, normalizeTitleForSearch } from './title-search';

const SELLER_SELECT = {
  id: true,
  nickname: true,
  avatarKey: true,
  campusVerificationStatus: true,
} satisfies Prisma.UserSelect;

type ListingWithSeller = Prisma.ListingGetPayload<{ include: { seller: { select: typeof SELLER_SELECT } } }>;

export interface ListingView {
  id: string;
  category: ListingCategory;
  title: string;
  originalPriceCents: number;
  priceCents: number;
  conditionLevel: BookCondition;
  conditionNote: string;
  status: ListingStatus;
  firstPublishedAt: string;
  createdAt: string;
  updatedAt: string;
  coverPlaceholder: string;
  coverSource: ListingCoverSource;
  coverImageKey: string | null;
  /** 卖家实拍图 key 列表（1–4 张，第一张为封面）。 */
  imageKeys: string[];
  seller: {
    id: string;
    nickname: string;
    avatarKey: string;
    verified: boolean;
    completedDeals: number;
  };
}

function imageKeysOf(listing: {
  imageKeys: Prisma.JsonValue;
  coverImageKey: string | null;
}): string[] {
  const raw = Array.isArray(listing.imageKeys) ? listing.imageKeys : [];
  const keys = raw.filter((key): key is string => typeof key === 'string' && key.length > 0);
  if (keys.length > 0) {
    return keys;
  }
  return listing.coverImageKey ? [listing.coverImageKey] : [];
}

function toView(listing: ListingWithSeller, completedDeals = 0): ListingView {
  return {
    id: listing.id,
    category: listing.category,
    title: listing.title,
    originalPriceCents: listing.originalPriceCents,
    priceCents: listing.priceCents,
    conditionLevel: listing.conditionLevel,
    conditionNote: listing.conditionNote,
    status: listing.status,
    firstPublishedAt: listing.firstPublishedAt.toISOString(),
    createdAt: listing.createdAt.toISOString(),
    updatedAt: listing.updatedAt.toISOString(),
    coverPlaceholder: coverPlaceholderFor(listing.category),
    coverSource: listing.coverSource,
    coverImageKey: listing.coverImageKey,
    imageKeys: imageKeysOf(listing),
    seller: {
      id: listing.seller.id,
      nickname: listing.seller.nickname,
      avatarKey: listing.seller.avatarKey,
      verified: listing.seller.campusVerificationStatus === 'VERIFIED',
      completedDeals,
    },
  };
}

@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(CONTENT_SECURITY_PROVIDER) private readonly contentSecurity: ContentSecurityProvider,
    private readonly listingImages: ListingImagesService,
  ) {}

  private assertPrice(originalPriceCents: number, priceCents: number): void {
    if (priceCents > originalPriceCents) {
      throw new UnprocessableEntityException({
        code: 'PRICE_EXCEEDS_ORIGINAL',
        message: '二手价不能高于原价',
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

  private async completedDealCounts(sellerIds: string[]): Promise<Map<string, number>> {
    const unique = [...new Set(sellerIds)];
    if (unique.length === 0) {
      return new Map();
    }
    const grouped = await this.prisma.reservation.groupBy({
      by: ['sellerId'],
      where: { sellerId: { in: unique }, status: 'COMPLETED' },
      _count: { _all: true },
    });
    return new Map(grouped.map((row) => [row.sellerId, row._count._all]));
  }

  async listPublic(query: ListListingsDto) {
    const limit = query.limit ?? 20;
    const cursor = this.decodeCursor(query.cursor);
    const where: Prisma.ListingWhereInput = {
      status: 'ON_SALE',
      ...(query.category ? { category: query.category } : {}),
      ...(cursor
        ? {
            OR: [
              { firstPublishedAt: { lt: cursor.at } },
              { firstPublishedAt: cursor.at, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.listing.findMany({
      where,
      orderBy: [{ firstPublishedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { seller: { select: SELLER_SELECT } },
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const completed = await this.completedDealCounts(page.map((row) => row.sellerId));
    return {
      items: page.map((row) => toView(row, completed.get(row.sellerId) ?? 0)),
      nextCursor:
        hasMore && last
          ? encodeTimeIdCursor({ at: last.firstPublishedAt, id: last.id })
          : null,
    };
  }

  async search(query: SearchListingsDto) {
    const keyword = normalizeTitleForSearch(query.q);
    const keywordLength = Array.from(keyword).length;
    if (keywordLength === 0) {
      throw new BadRequestException({
        code: 'INVALID_SEARCH_QUERY',
        message: '请输入书名关键词',
      });
    }
    if (keywordLength > 30) {
      throw new BadRequestException({
        code: 'SEARCH_QUERY_TOO_LONG',
        message: '搜索关键词不能超过 30 个字符',
      });
    }
    const limit = query.limit ?? 20;
    const cursor = this.decodeCursor(query.cursor);
    const where: Prisma.ListingWhereInput = {
      status: 'ON_SALE',
      titleSearch: { contains: escapeLikePattern(keyword) },
      ...(cursor
        ? {
            OR: [
              { firstPublishedAt: { lt: cursor.at } },
              { firstPublishedAt: cursor.at, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.listing.findMany({
      where,
      orderBy: [{ firstPublishedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { seller: { select: SELLER_SELECT } },
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const completed = await this.completedDealCounts(page.map((row) => row.sellerId));
    return {
      items: page.map((row) => toView(row, completed.get(row.sellerId) ?? 0)),
      nextCursor:
        hasMore && last
          ? encodeTimeIdCursor({ at: last.firstPublishedAt, id: last.id })
          : null,
    };
  }

  async listMine(sellerId: string, query: MyListingsQueryDto) {
    const limit = query.limit ?? 20;
    const cursor = this.decodeCursor(query.cursor);
    const rows = await this.prisma.listing.findMany({
      where: {
        sellerId,
        ...(cursor
          ? {
              OR: [
                { updatedAt: { lt: cursor.at } },
                { updatedAt: cursor.at, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { seller: { select: SELLER_SELECT } },
    });
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const completed = await this.completedDealCounts(page.map((row) => row.sellerId));
    return {
      items: page.map((row) => toView(row, completed.get(row.sellerId) ?? 0)),
      nextCursor:
        hasMore && last ? encodeTimeIdCursor({ at: last.updatedAt, id: last.id }) : null,
    };
  }

  async getDetail(id: string): Promise<{ data: ListingView }> {
    const listing = await this.prisma.listing.findUnique({
      where: { id },
      include: { seller: { select: SELLER_SELECT } },
    });
    if (!listing || listing.status === 'REMOVED' || listing.status === 'FORCE_DELISTED') {
      throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在或不可查看' });
    }
    const completedDeals = await this.prisma.reservation.count({
      where: { sellerId: listing.sellerId, status: 'COMPLETED' },
    });
    return { data: toView(listing, completedDeals) };
  }

  async create(
    actor: Pick<User, 'id' | 'openid'>,
    dto: CreateListingDto,
    idempotencyKey?: string,
  ): Promise<{ data: ListingView }> {
    if (!idempotencyKey) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: '发布书目必须提供 Idempotency-Key 请求头',
      });
    }
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)
    ) {
      throw new BadRequestException({
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'Idempotency-Key 必须是 UUID',
      });
    }
    this.assertPrice(dto.originalPriceCents, dto.priceCents);
    this.listingImages.assertOwnedImageKeys(actor.id, dto.imageKeys);
    await Promise.all([
      this.contentSecurity.checkText({ scene: 'listing_title', openid: actor.openid, text: dto.title }),
      this.contentSecurity.checkText({ scene: 'listing_note', openid: actor.openid, text: dto.conditionNote }),
    ]);
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          category: dto.category,
          title: dto.title,
          originalPriceCents: dto.originalPriceCents,
          priceCents: dto.priceCents,
          conditionLevel: dto.conditionLevel,
          conditionNote: dto.conditionNote,
          imageKeys: dto.imageKeys,
        }),
        'utf8',
      )
      .digest('hex');
    const ttlHours = this.config.get<number>('IDEMPOTENCY_TTL_HOURS') ?? 24;
    const scope = 'listing.create';

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${actor.id}:${scope}:${idempotencyKey}`}))`;
      const existing = await tx.idempotencyRecord.findUnique({
        where: { userId_scope_key: { userId: actor.id, scope, key: idempotencyKey } },
      });
      const now = new Date();
      if (existing && existing.expiresAt.getTime() > now.getTime()) {
        if (existing.requestHash !== requestHash) {
          throw new ConflictException({
            code: 'IDEMPOTENCY_KEY_CONFLICT',
            message: '相同幂等键不能用于不同的发布内容',
          });
        }
        return existing.responseJson as unknown as { data: ListingView };
      }
      if (existing) {
        await tx.idempotencyRecord.delete({ where: { id: existing.id } });
      }
      const sellerLocks = await tx.$queryRaw<Array<{ status: string }>>`
        SELECT status::text AS status FROM users WHERE id = ${actor.id}::uuid FOR UPDATE
      `;
      if (sellerLocks[0]?.status !== 'ACTIVE') {
        throw new ForbiddenException({ code: 'ACCOUNT_BANNED', message: '账号已被封禁，不能发布书目' });
      }
      const listing = await tx.listing.create({
        data: {
          sellerId: actor.id,
          category: dto.category,
          title: dto.title,
          titleSearch: normalizeTitleForSearch(dto.title),
          originalPriceCents: dto.originalPriceCents,
          priceCents: dto.priceCents,
          conditionLevel: dto.conditionLevel,
          conditionNote: dto.conditionNote,
          coverSource: 'SELLER',
          coverImageKey: dto.imageKeys[0],
          imageKeys: dto.imageKeys,
          status: 'ON_SALE',
        },
        include: { seller: { select: SELLER_SELECT } },
      });
      const completedDeals = await tx.reservation.count({
        where: { sellerId: actor.id, status: 'COMPLETED' },
      });
      const response = { data: toView(listing, completedDeals) };
      await tx.idempotencyRecord.create({
        data: {
          userId: actor.id,
          scope,
          key: idempotencyKey,
          requestHash,
          responseStatus: 201,
          responseJson: response as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(now.getTime() + ttlHours * 60 * 60 * 1000),
        },
      });
      return response;
    });
  }

  async update(
    id: string,
    actor: Pick<User, 'id' | 'openid'>,
    dto: UpdateListingDto,
  ): Promise<{ data: ListingView }> {
    const existing = await this.findOwnedEditable(id, actor.id);
    const nextOriginal = dto.originalPriceCents ?? existing.originalPriceCents;
    const nextPrice = dto.priceCents ?? existing.priceCents;
    this.assertPrice(nextOriginal, nextPrice);
    if (dto.imageKeys !== undefined) {
      this.listingImages.assertOwnedImageKeys(actor.id, dto.imageKeys);
    }
    await Promise.all([
      dto.title !== undefined
        ? this.contentSecurity.checkText({ scene: 'listing_title', openid: actor.openid, text: dto.title })
        : Promise.resolve(),
      dto.conditionNote !== undefined
        ? this.contentSecurity.checkText({ scene: 'listing_note', openid: actor.openid, text: dto.conditionNote })
        : Promise.resolve(),
    ]);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM listings WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.listing.findUniqueOrThrow({ where: { id } });
      if (current.sellerId !== actor.id) {
        throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
      }
      if (current.status !== 'ON_SALE' && current.status !== 'DELISTED') {
        throw new ConflictException({ code: 'LISTING_NOT_EDITABLE', message: '当前状态的书目不可编辑' });
      }
      // Recompute from the freshly locked row: a concurrent edit may have changed the other price.
      this.assertPrice(
        dto.originalPriceCents ?? current.originalPriceCents,
        dto.priceCents ?? current.priceCents,
      );
      const updated = await tx.listing.update({
        where: { id },
        data: {
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.title !== undefined
            ? { title: dto.title, titleSearch: normalizeTitleForSearch(dto.title) }
            : {}),
          ...(dto.imageKeys !== undefined
            ? {
                imageKeys: dto.imageKeys,
                coverSource: 'SELLER' as const,
                coverImageKey: dto.imageKeys[0],
              }
            : {}),
          ...(dto.originalPriceCents !== undefined ? { originalPriceCents: dto.originalPriceCents } : {}),
          ...(dto.priceCents !== undefined ? { priceCents: dto.priceCents } : {}),
          ...(dto.conditionLevel !== undefined ? { conditionLevel: dto.conditionLevel } : {}),
          ...(dto.conditionNote !== undefined ? { conditionNote: dto.conditionNote } : {}),
        },
        include: { seller: { select: SELLER_SELECT } },
      });
      const completedDeals = await tx.reservation.count({
        where: { sellerId: actor.id, status: 'COMPLETED' },
      });
      return { data: toView(updated, completedDeals) };
    });
  }

  async delist(id: string, actor: Pick<User, 'id'>): Promise<{ data: ListingView }> {
    return this.transition(id, actor.id, 'ON_SALE', 'DELISTED');
  }

  async relist(id: string, actor: Pick<User, 'id' | 'openid'>): Promise<{ data: ListingView }> {
    const existing = await this.prisma.listing.findUnique({ where: { id } });
    if (!existing || existing.sellerId !== actor.id) {
      throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
    }
    if (existing.status !== 'DELISTED') {
      throw new ConflictException({ code: 'INVALID_STATE_TRANSITION', message: '当前状态不可重新上架' });
    }
    await Promise.all([
      this.contentSecurity.checkText({ scene: 'listing_title', openid: actor.openid, text: existing.title }),
      this.contentSecurity.checkText({ scene: 'listing_note', openid: actor.openid, text: existing.conditionNote }),
    ]);
    return this.transition(id, actor.id, 'DELISTED', 'ON_SALE');
  }

  private async findOwnedEditable(id: string, sellerId: string) {
    const existing = await this.prisma.listing.findUnique({ where: { id } });
    if (!existing || existing.sellerId !== sellerId) {
      throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
    }
    if (existing.status !== 'ON_SALE' && existing.status !== 'DELISTED') {
      throw new ConflictException({ code: 'LISTING_NOT_EDITABLE', message: '当前状态的书目不可编辑' });
    }
    return existing;
  }

  private async transition(
    id: string,
    sellerId: string,
    from: ListingStatus,
    to: ListingStatus,
  ): Promise<{ data: ListingView }> {
    return this.prisma.$transaction(async (tx) => {
      if (to === 'ON_SALE') {
        const sellerLocks = await tx.$queryRaw<Array<{ status: string }>>`
          SELECT status::text AS status FROM users WHERE id = ${sellerId}::uuid FOR UPDATE
        `;
        if (sellerLocks[0]?.status !== 'ACTIVE') {
          throw new ForbiddenException({ code: 'ACCOUNT_BANNED', message: '账号已被封禁，不能重新上架' });
        }
      }
      await tx.$queryRaw`SELECT id FROM listings WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.listing.findUnique({ where: { id } });
      if (!current || current.sellerId !== sellerId) {
        throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
      }
      if (current.status !== from) {
        throw new ConflictException({ code: 'INVALID_STATE_TRANSITION', message: '当前状态不允许此操作' });
      }
      const updated = await tx.listing.update({
        where: { id },
        data: { status: to },
        include: { seller: { select: SELLER_SELECT } },
      });
      const completedDeals = await tx.reservation.count({
        where: { sellerId, status: 'COMPLETED' },
      });
      return { data: toView(updated, completedDeals) };
    });
  }
}
