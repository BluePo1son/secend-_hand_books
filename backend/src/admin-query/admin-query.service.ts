import { Injectable, NotFoundException } from '@nestjs/common';
import {
  AppealStatus,
  CampusVerificationStatus,
  EnforcementCaseStatus,
  EnforcementCaseType,
  ListingStatus,
  Prisma,
  ReportStatus,
  ReservationStatus,
  UserStatus,
} from '@prisma/client';
import { escapeLikePattern, normalizeTitleForSearch } from '../listings/title-search';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminListingsQueryDto,
  AdminOverviewQueryDto,
  AdminReservationsQueryDto,
  AdminUsersQueryDto,
} from './dto/admin-query.dto';
import {
  DAY_MS,
  dayRange,
  decodePageCursor,
  encodePageCursor,
  resolveOverviewRange,
  shanghaiDayKey,
  toIso,
} from './admin-query.util';

const SELLER_SELECT = {
  id: true,
  nickname: true,
  status: true,
  campusVerificationStatus: true,
} as const;

const PARTY_SELECT = { id: true, nickname: true, status: true } as const;

const LISTING_BRIEF_SELECT = {
  id: true,
  title: true,
  status: true,
  priceCents: true,
  coverSource: true,
  coverImageKey: true,
} as const;

const ALL_LISTING_STATUSES: ListingStatus[] = [
  'ON_SALE',
  'RESERVATION_PENDING',
  'RESERVED',
  'SOLD',
  'DELISTED',
  'FORCE_DELISTED',
  'REMOVED',
];

const ALL_RESERVATION_STATUSES: ReservationStatus[] = [
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
];

const ALL_REPORT_STATUSES: ReportStatus[] = ['OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED'];
const ALL_APPEAL_STATUSES: AppealStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED'];

function tally<K extends string>(
  groups: ReadonlyArray<Record<string, unknown>>,
  key: string,
): Record<K, number> {
  const result = {} as Record<K, number>;
  for (const group of groups) {
    const name = group[key] as K;
    const count = (group._count as { _all: number })._all;
    result[name] = count;
  }
  return result;
}

function pick<K extends string>(map: Record<K, number>, keys: readonly K[]): Record<K, number> {
  const result = {} as Record<K, number>;
  for (const key of keys) {
    result[key] = map[key] ?? 0;
  }
  return result;
}

function coverUrl(row: { coverSource: string; coverImageKey: string | null }): string | null {
  return row.coverSource === 'SELLER' && row.coverImageKey ? row.coverImageKey : null;
}

function imageKeyList(value: Prisma.JsonValue): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

@Injectable()
export class AdminQueryService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- overview

  private async dailyCounts(
    table: 'users' | 'listings' | 'reservations' | 'reports' | 'appeals',
    column: string,
    start: Date,
    end: Date,
    extra?: Prisma.Sql,
  ): Promise<Map<string, number>> {
    const rows = await this.prisma.$queryRaw<Array<{ day: string; count: number }>>(Prisma.sql`
      SELECT to_char(date_trunc('day', ${Prisma.raw(column)} AT TIME ZONE 'Asia/Shanghai'), 'YYYY-MM-DD') AS day,
             COUNT(*)::int AS count
      FROM ${Prisma.raw(table)}
      WHERE ${Prisma.raw(column)} >= ${start} AND ${Prisma.raw(column)} < ${end}
        ${extra ? Prisma.sql`AND ${extra}` : Prisma.empty}
      GROUP BY 1
    `);
    return new Map(rows.map((row) => [row.day, Number(row.count)]));
  }

  async overview(query: AdminOverviewQueryDto) {
    const now = new Date();
    const range = resolveOverviewRange(query.from, query.to, now);
    const rangeFilter = { gte: range.start, lt: range.endExclusive };

    const [
      userStatusGroups,
      userVerificationGroups,
      usersNew,
      listingGroups,
      listingsNew,
      reservationGroups,
      reservationsNew,
      reportGroups,
      flaggedPending,
      appealGroups,
      activeCaseGroups,
      revokedCases,
      pendingVerifications,
      newUsersTrend,
      newListingsTrend,
      newReservationsTrend,
      completedReservationsTrend,
      newReportsTrend,
      resolvedReportsTrend,
      decidedAppealsTrend,
    ] = await Promise.all([
      this.prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.user.groupBy({ by: ['campusVerificationStatus'], _count: { _all: true } }),
      this.prisma.user.count({ where: { createdAt: rangeFilter } }),
      this.prisma.listing.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.listing.count({ where: { createdAt: rangeFilter } }),
      this.prisma.reservation.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.reservation.count({ where: { createdAt: rangeFilter } }),
      this.prisma.report.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.report.count({
        where: { status: { in: ['OPEN', 'IN_REVIEW'] }, scanStatus: 'FLAGGED' },
      }),
      this.prisma.appeal.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.enforcementCase.groupBy({
        by: ['caseType'],
        where: { status: EnforcementCaseStatus.ACTIVE },
        _count: { _all: true },
      }),
      this.prisma.enforcementCase.count({ where: { status: EnforcementCaseStatus.REVOKED } }),
      this.prisma.campusVerification.count({ where: { status: 'PENDING' } }),
      this.dailyCounts('users', 'created_at', range.start, range.endExclusive),
      this.dailyCounts('listings', 'created_at', range.start, range.endExclusive),
      this.dailyCounts('reservations', 'created_at', range.start, range.endExclusive),
      this.dailyCounts('reservations', 'completed_at', range.start, range.endExclusive, Prisma.sql`status = 'COMPLETED'`),
      this.dailyCounts('reports', 'created_at', range.start, range.endExclusive),
      this.dailyCounts('reports', 'handled_at', range.start, range.endExclusive, Prisma.sql`status IN ('RESOLVED', 'DISMISSED')`),
      this.dailyCounts('appeals', 'decided_at', range.start, range.endExclusive, Prisma.sql`status IN ('ACCEPTED', 'REJECTED')`),
    ]);

    const userStatus = tally<UserStatus>(userStatusGroups, 'status');
    const userVerification = tally<CampusVerificationStatus>(
      userVerificationGroups,
      'campusVerificationStatus',
    );
    const listingStatus = pick(tally<ListingStatus>(listingGroups, 'status'), ALL_LISTING_STATUSES);
    const reservationStatus = pick(
      tally<ReservationStatus>(reservationGroups, 'status'),
      ALL_RESERVATION_STATUSES,
    );
    const reportStatus = pick(tally<ReportStatus>(reportGroups, 'status'), ALL_REPORT_STATUSES);
    const appealStatus = pick(tally<AppealStatus>(appealGroups, 'status'), ALL_APPEAL_STATUSES);
    const activeCases = pick(
      tally<EnforcementCaseType>(activeCaseGroups, 'caseType'),
      ['FORCE_DELIST', 'PERMANENT_REMOVE'] as const,
    );

    const listingTotal = ALL_LISTING_STATUSES.reduce((sum, key) => sum + listingStatus[key], 0);
    const reservationTotal = ALL_RESERVATION_STATUSES.reduce(
      (sum, key) => sum + reservationStatus[key],
      0,
    );

    const trend: Array<Record<string, string | number>> = [];
    for (let index = 0; index < range.days; index += 1) {
      const day = shanghaiDayKey(new Date(range.start.getTime() + index * DAY_MS));
      trend.push({
        date: day,
        newUsers: newUsersTrend.get(day) ?? 0,
        newListings: newListingsTrend.get(day) ?? 0,
        newReservations: newReservationsTrend.get(day) ?? 0,
        completedReservations: completedReservationsTrend.get(day) ?? 0,
        newReports: newReportsTrend.get(day) ?? 0,
        resolvedReports: resolvedReportsTrend.get(day) ?? 0,
        decidedAppeals: decidedAppealsTrend.get(day) ?? 0,
      });
    }

    const openReports = reportStatus.OPEN + reportStatus.IN_REVIEW;
    const pendingAppeals = appealStatus.SUBMITTED + appealStatus.UNDER_REVIEW;

    return {
      data: {
        generatedAt: now.toISOString(),
        timezone: 'Asia/Shanghai',
        range: { from: range.from, to: range.to },
        totals: {
          users: {
            total: (userStatus.ACTIVE ?? 0) + (userStatus.BANNED ?? 0),
            active: userStatus.ACTIVE ?? 0,
            banned: userStatus.BANNED ?? 0,
            verified: userVerification.VERIFIED ?? 0,
            pendingVerification: userVerification.PENDING ?? 0,
            newInRange: usersNew,
          },
          listings: {
            total: listingTotal,
            onSale: listingStatus.ON_SALE,
            reservationPending: listingStatus.RESERVATION_PENDING,
            reserved: listingStatus.RESERVED,
            sold: listingStatus.SOLD,
            delisted: listingStatus.DELISTED,
            forceDelisted: listingStatus.FORCE_DELISTED,
            removed: listingStatus.REMOVED,
            newInRange: listingsNew,
          },
          reservations: {
            total: reservationTotal,
            pendingConfirmation: reservationStatus.PENDING_CONFIRMATION,
            confirmed: reservationStatus.CONFIRMED,
            completed: reservationStatus.COMPLETED,
            rejected: reservationStatus.REJECTED,
            cancelled: reservationStatus.CANCELLED,
            expired: reservationStatus.EXPIRED,
            newInRange: reservationsNew,
          },
          reports: {
            open: reportStatus.OPEN,
            inReview: reportStatus.IN_REVIEW,
            resolved: reportStatus.RESOLVED,
            dismissed: reportStatus.DISMISSED,
            flaggedPending,
          },
          appeals: {
            submitted: appealStatus.SUBMITTED,
            underReview: appealStatus.UNDER_REVIEW,
            accepted: appealStatus.ACCEPTED,
            rejected: appealStatus.REJECTED,
          },
          enforcementCases: {
            activeForceDelist: activeCases.FORCE_DELIST,
            activePermanentRemove: activeCases.PERMANENT_REMOVE,
            revoked: revokedCases,
          },
        },
        todos: {
          pendingVerifications,
          openReports,
          flaggedPendingReports: flaggedPending,
          pendingAppeals,
        },
        trend,
      },
    };
  }

  // ---------------------------------------------------------------- listings

  async listings(query: AdminListingsQueryDto) {
    const limit = query.limit ?? 20;
    const cursor = decodePageCursor(query.cursor);
    const createdRange = dayRange(query.from, query.to);
    const baseWhere: Prisma.ListingWhereInput = {
      ...(query.q
        ? { titleSearch: { contains: escapeLikePattern(normalizeTitleForSearch(query.q)) } }
        : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.sellerId ? { sellerId: query.sellerId } : {}),
      ...(createdRange ? { createdAt: createdRange } : {}),
    };
    const where: Prisma.ListingWhereInput = cursor
      ? {
          AND: [
            baseWhere,
            {
              OR: [
                { createdAt: { lt: cursor.at } },
                { createdAt: cursor.at, id: { lt: cursor.id } },
              ],
            },
          ],
        }
      : baseWhere;

    const [rows, total] = await Promise.all([
      this.prisma.listing.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        include: { seller: { select: SELLER_SELECT } },
      }),
      this.prisma.listing.count({ where: baseWhere }),
    ]);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const ids = page.map((row) => row.id);

    const [activeCases, activeReservations, openReportGroups] = await Promise.all([
      this.prisma.enforcementCase.findMany({
        where: { listingId: { in: ids }, status: EnforcementCaseStatus.ACTIVE },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, listingId: true, caseType: true, createdAt: true },
      }),
      this.prisma.reservation.findMany({
        where: {
          listingId: { in: ids },
          status: { in: ['PENDING_CONFIRMATION', 'CONFIRMED'] },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, listingId: true, status: true, slotStart: true },
      }),
      this.prisma.report.groupBy({
        by: ['targetId'],
        where: {
          targetType: 'LISTING',
          targetId: { in: ids },
          status: { in: ['OPEN', 'IN_REVIEW'] },
        },
        _count: { _all: true },
      }),
    ]);

    const caseByListing = new Map<string, (typeof activeCases)[number]>();
    for (const item of activeCases) {
      if (!caseByListing.has(item.listingId)) {
        caseByListing.set(item.listingId, item);
      }
    }
    const reservationByListing = new Map<string, (typeof activeReservations)[number]>();
    for (const item of activeReservations) {
      if (!reservationByListing.has(item.listingId)) {
        reservationByListing.set(item.listingId, item);
      }
    }
    const reportCountByListing = new Map(
      openReportGroups.map((group) => [group.targetId, group._count._all]),
    );

    return {
      data: {
        items: page.map((row) => {
          const activeCase = caseByListing.get(row.id);
          const activeReservation = reservationByListing.get(row.id);
          return {
            id: row.id,
            title: row.title,
            category: row.category,
            conditionLevel: row.conditionLevel,
            originalPriceCents: row.originalPriceCents,
            priceCents: row.priceCents,
            status: row.status,
            coverSource: row.coverSource,
            coverImageUrl: coverUrl(row),
            imageCount: imageKeyList(row.imageKeys).length,
            seller: row.seller,
            latestActiveCase: activeCase
              ? {
                  id: activeCase.id,
                  caseType: activeCase.caseType,
                  createdAt: activeCase.createdAt.toISOString(),
                }
              : null,
            activeReservation: activeReservation
              ? {
                  id: activeReservation.id,
                  status: activeReservation.status,
                  slotStart: activeReservation.slotStart.toISOString(),
                }
              : null,
            openReportCount: reportCountByListing.get(row.id) ?? 0,
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            firstPublishedAt: row.firstPublishedAt.toISOString(),
          };
        }),
        nextCursor: hasMore && last ? encodePageCursor(last.createdAt, last.id) : null,
      },
      meta: { total },
    };
  }

  async listingDetail(id: string) {
    const row = await this.prisma.listing.findUnique({
      where: { id },
      include: { seller: { select: SELLER_SELECT } },
    });
    if (!row) {
      throw new NotFoundException({ code: 'LISTING_NOT_FOUND', message: '书目不存在' });
    }
    const [cases, reservations, reports, activeCases, activeReservations, openReportCount] =
      await Promise.all([
        this.prisma.enforcementCase.findMany({
          where: { listingId: id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
          select: {
            id: true,
            caseType: true,
            status: true,
            reasonCode: true,
            reasonDetail: true,
            ruleBasis: true,
            evidenceRefs: true,
            previousListingStatus: true,
            createdByAdminId: true,
            createdAt: true,
            revokedByAdminId: true,
            revokedAt: true,
            restorationStatus: true,
          },
        }),
        this.prisma.reservation.findMany({
          where: { listingId: id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
          select: {
            id: true,
            status: true,
            slotStart: true,
            slotEnd: true,
            locationNameSnapshot: true,
            createdAt: true,
            confirmationDeadline: true,
            completedAt: true,
            cancelledAt: true,
            cancelledBy: true,
            buyer: { select: { id: true, nickname: true } },
          },
        }),
        this.prisma.report.findMany({
          where: { targetType: 'LISTING', targetId: id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 20,
          select: {
            id: true,
            reasonCode: true,
            status: true,
            scanStatus: true,
            createdAt: true,
            handledAt: true,
          },
        }),
        this.prisma.enforcementCase.findMany({
          where: { listingId: id, status: EnforcementCaseStatus.ACTIVE },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, caseType: true, createdAt: true },
        }),
        this.prisma.reservation.findMany({
          where: {
            listingId: id,
            status: { in: ['PENDING_CONFIRMATION', 'CONFIRMED'] },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, status: true, slotStart: true },
        }),
        this.prisma.report.count({
          where: {
            targetType: 'LISTING',
            targetId: id,
            status: { in: ['OPEN', 'IN_REVIEW'] },
          },
        }),
      ]);

    const keys = imageKeyList(row.imageKeys);
    const latestActiveCase = activeCases[0];
    const activeReservation = activeReservations[0];

    return {
      data: {
        id: row.id,
        title: row.title,
        category: row.category,
        conditionLevel: row.conditionLevel,
        conditionNote: row.conditionNote,
        originalPriceCents: row.originalPriceCents,
        priceCents: row.priceCents,
        status: row.status,
        coverSource: row.coverSource,
        coverImageUrl: coverUrl(row),
        imageCount: keys.length,
        images: keys,
        seller: row.seller,
        latestActiveCase: latestActiveCase
          ? {
              id: latestActiveCase.id,
              caseType: latestActiveCase.caseType,
              createdAt: latestActiveCase.createdAt.toISOString(),
            }
          : null,
        activeReservation: activeReservation
          ? {
              id: activeReservation.id,
              status: activeReservation.status,
              slotStart: activeReservation.slotStart.toISOString(),
            }
          : null,
        openReportCount,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        firstPublishedAt: row.firstPublishedAt.toISOString(),
        cases: cases.map((item) => ({
          id: item.id,
          caseType: item.caseType,
          status: item.status,
          reasonCode: item.reasonCode,
          reasonDetail: item.reasonDetail,
          ruleBasis: item.ruleBasis,
          evidenceRefs: item.evidenceRefs,
          previousListingStatus: item.previousListingStatus,
          createdByAdminId: item.createdByAdminId,
          createdAt: item.createdAt.toISOString(),
          revokedByAdminId: item.revokedByAdminId,
          revokedAt: toIso(item.revokedAt),
          restorationStatus: item.restorationStatus,
        })),
        reservations: reservations.map((item) => ({
          id: item.id,
          status: item.status,
          buyer: item.buyer,
          slotStart: item.slotStart.toISOString(),
          slotEnd: item.slotEnd.toISOString(),
          locationNameSnapshot: item.locationNameSnapshot,
          createdAt: item.createdAt.toISOString(),
          confirmationDeadline: item.confirmationDeadline.toISOString(),
          completedAt: toIso(item.completedAt),
          cancelledAt: toIso(item.cancelledAt),
          cancelledBy: item.cancelledBy,
        })),
        reports: reports.map((item) => ({
          id: item.id,
          reasonCode: item.reasonCode,
          status: item.status,
          scanStatus: item.scanStatus,
          createdAt: item.createdAt.toISOString(),
          handledAt: toIso(item.handledAt),
        })),
      },
    };
  }

  // ------------------------------------------------------------------- users

  private async userCountMaps(ids: string[]) {
    const [listingTotals, listingOnSale, reportsMade, reportsAgainst, appealsMade] =
      await Promise.all([
        this.prisma.listing.groupBy({
          by: ['sellerId'],
          where: { sellerId: { in: ids } },
          _count: { _all: true },
        }),
        this.prisma.listing.groupBy({
          by: ['sellerId'],
          where: { sellerId: { in: ids }, status: 'ON_SALE' },
          _count: { _all: true },
        }),
        this.prisma.report.groupBy({
          by: ['reporterId'],
          where: { reporterId: { in: ids } },
          _count: { _all: true },
        }),
        this.prisma.report.groupBy({
          by: ['targetId'],
          where: { targetType: 'USER', targetId: { in: ids } },
          _count: { _all: true },
        }),
        this.prisma.appeal.groupBy({
          by: ['appellantUserId'],
          where: { appellantUserId: { in: ids } },
          _count: { _all: true },
        }),
      ]);
    const toMap = (groups: Array<{ _count: { _all: number } } & Record<string, unknown>>, key: string) =>
      new Map(groups.map((group) => [group[key] as string, group._count._all]));
    return {
      listings: toMap(listingTotals, 'sellerId'),
      onSaleListings: toMap(listingOnSale, 'sellerId'),
      reportsMade: toMap(reportsMade, 'reporterId'),
      reportsAgainst: toMap(reportsAgainst, 'targetId'),
      appealsMade: toMap(appealsMade, 'appellantUserId'),
    };
  }

  async users(query: AdminUsersQueryDto) {
    const limit = query.limit ?? 20;
    const cursor = decodePageCursor(query.cursor);
    const createdRange = dayRange(query.from, query.to);
    const keyword = query.q ? escapeLikePattern(query.q) : undefined;
    const baseWhere: Prisma.UserWhereInput = {
      ...(keyword
        ? {
            OR: [
              { nickname: { contains: keyword, mode: 'insensitive' } },
              { studentIdMasked: { contains: keyword, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.id ? { id: query.id } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.verification ? { campusVerificationStatus: query.verification } : {}),
      ...(createdRange ? { createdAt: createdRange } : {}),
    };
    const where: Prisma.UserWhereInput = cursor
      ? {
          AND: [
            baseWhere,
            {
              OR: [
                { createdAt: { lt: cursor.at } },
                { createdAt: cursor.at, id: { lt: cursor.id } },
              ],
            },
          ],
        }
      : baseWhere;

    const select = {
      id: true,
      nickname: true,
      studentIdMasked: true,
      status: true,
      bannedAt: true,
      bannedReason: true,
      campusVerificationStatus: true,
      verifiedAt: true,
      createdAt: true,
      updatedAt: true,
    } as const;

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select,
      }),
      this.prisma.user.count({ where: baseWhere }),
    ]);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const counts = await this.userCountMaps(page.map((row) => row.id));

    return {
      data: {
        items: page.map((row) => ({
          id: row.id,
          nickname: row.nickname,
          studentIdMasked: row.studentIdMasked,
          status: row.status,
          bannedAt: toIso(row.bannedAt),
          bannedReason: row.bannedReason,
          campusVerificationStatus: row.campusVerificationStatus,
          verifiedAt: toIso(row.verifiedAt),
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          counts: {
            listings: counts.listings.get(row.id) ?? 0,
            onSaleListings: counts.onSaleListings.get(row.id) ?? 0,
            reportsMade: counts.reportsMade.get(row.id) ?? 0,
            reportsAgainst: counts.reportsAgainst.get(row.id) ?? 0,
            appealsMade: counts.appealsMade.get(row.id) ?? 0,
          },
        })),
        nextCursor: hasMore && last ? encodePageCursor(last.createdAt, last.id) : null,
      },
      meta: { total },
    };
  }

  async userDetail(id: string) {
    const row = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        nickname: true,
        studentIdMasked: true,
        status: true,
        bannedAt: true,
        bannedReason: true,
        campusVerificationStatus: true,
        verifiedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!row) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: '用户不存在' });
    }
    const [
      verification,
      listingGroups,
      reservationsAsBuyer,
      reservationsAsSeller,
      activeCases,
      enforcementCases,
      appeals,
      counts,
    ] = await Promise.all([
      this.prisma.campusVerification.findFirst({
        where: { userId: id },
        orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          method: true,
          status: true,
          submittedAt: true,
          reviewedAt: true,
          decisionReason: true,
        },
      }),
      this.prisma.listing.groupBy({
        by: ['status'],
        where: { sellerId: id },
        _count: { _all: true },
      }),
      this.prisma.reservation.count({ where: { buyerId: id } }),
      this.prisma.reservation.count({ where: { sellerId: id } }),
      this.prisma.enforcementCase.count({
        where: { status: EnforcementCaseStatus.ACTIVE, listing: { sellerId: id } },
      }),
      this.prisma.enforcementCase.findMany({
        where: { listing: { sellerId: id } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
        select: {
          id: true,
          listingId: true,
          caseType: true,
          status: true,
          reasonCode: true,
          createdAt: true,
          revokedAt: true,
          restorationStatus: true,
          listing: { select: { title: true } },
        },
      }),
      this.prisma.appeal.findMany({
        where: { appellantUserId: id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 20,
        select: {
          id: true,
          caseId: true,
          status: true,
          createdAt: true,
          decidedAt: true,
          resultingStatus: true,
        },
      }),
      this.userCountMaps([id]),
    ]);

    const listingsByStatus = pick(tally<ListingStatus>(listingGroups, 'status'), ALL_LISTING_STATUSES);

    return {
      data: {
        id: row.id,
        nickname: row.nickname,
        studentIdMasked: row.studentIdMasked,
        status: row.status,
        bannedAt: toIso(row.bannedAt),
        bannedReason: row.bannedReason,
        campusVerificationStatus: row.campusVerificationStatus,
        verifiedAt: toIso(row.verifiedAt),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        verification: verification
          ? {
              id: verification.id,
              method: verification.method,
              status: verification.status,
              submittedAt: verification.submittedAt.toISOString(),
              reviewedAt: toIso(verification.reviewedAt),
              decisionReason: verification.decisionReason,
            }
          : null,
        counts: {
          listings: counts.listings.get(id) ?? 0,
          onSaleListings: counts.onSaleListings.get(id) ?? 0,
          reportsMade: counts.reportsMade.get(id) ?? 0,
          reportsAgainst: counts.reportsAgainst.get(id) ?? 0,
          appealsMade: counts.appealsMade.get(id) ?? 0,
          listingsByStatus,
          reservationsAsBuyer,
          reservationsAsSeller,
          activeCases,
        },
        enforcementCases: enforcementCases.map((item) => ({
          id: item.id,
          listingId: item.listingId,
          listingTitle: item.listing.title,
          caseType: item.caseType,
          status: item.status,
          reasonCode: item.reasonCode,
          createdAt: item.createdAt.toISOString(),
          revokedAt: toIso(item.revokedAt),
          restorationStatus: item.restorationStatus,
        })),
        appeals: appeals.map((item) => ({
          id: item.id,
          caseId: item.caseId,
          status: item.status,
          createdAt: item.createdAt.toISOString(),
          decidedAt: toIso(item.decidedAt),
          resultingStatus: item.resultingStatus,
        })),
      },
    };
  }

  // ------------------------------------------------------------ reservations

  private reservationSelect() {
    return {
      id: true,
      status: true,
      slotStart: true,
      slotEnd: true,
      locationNameSnapshot: true,
      confirmationDeadline: true,
      respondedAt: true,
      completedAt: true,
      cancelledAt: true,
      cancelledBy: true,
      createdAt: true,
      buyer: { select: PARTY_SELECT },
      seller: { select: PARTY_SELECT },
      listing: { select: LISTING_BRIEF_SELECT },
    } as const;
  }

  private reservationListView(row: {
    id: string;
    status: ReservationStatus;
    slotStart: Date;
    slotEnd: Date;
    locationNameSnapshot: string;
    confirmationDeadline: Date;
    respondedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    cancelledBy: string | null;
    createdAt: Date;
    buyer: { id: string; nickname: string; status: UserStatus };
    seller: { id: string; nickname: string; status: UserStatus };
    listing: {
      id: string;
      title: string;
      status: ListingStatus;
      priceCents: number;
      coverSource: string;
      coverImageKey: string | null;
    };
  }) {
    return {
      id: row.id,
      status: row.status,
      slotStart: row.slotStart.toISOString(),
      slotEnd: row.slotEnd.toISOString(),
      locationNameSnapshot: row.locationNameSnapshot,
      confirmationDeadline: row.confirmationDeadline.toISOString(),
      respondedAt: toIso(row.respondedAt),
      completedAt: toIso(row.completedAt),
      cancelledAt: toIso(row.cancelledAt),
      cancelledBy: row.cancelledBy,
      createdAt: row.createdAt.toISOString(),
      buyer: row.buyer,
      seller: row.seller,
      listing: {
        id: row.listing.id,
        title: row.listing.title,
        status: row.listing.status,
        priceCents: row.listing.priceCents,
        coverSource: row.listing.coverSource,
        coverImageUrl: coverUrl(row.listing),
      },
    };
  }

  async reservations(query: AdminReservationsQueryDto) {
    const limit = query.limit ?? 20;
    const cursor = decodePageCursor(query.cursor);
    const createdRange = dayRange(query.from, query.to);
    const slotRange = query.slotDate ? dayRange(query.slotDate, query.slotDate) : undefined;
    const baseWhere: Prisma.ReservationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.listingId ? { listingId: query.listingId } : {}),
      ...(query.buyerId ? { buyerId: query.buyerId } : {}),
      ...(query.sellerId ? { sellerId: query.sellerId } : {}),
      ...(createdRange ? { createdAt: createdRange } : {}),
      ...(slotRange ? { slotStart: slotRange } : {}),
    };
    const where: Prisma.ReservationWhereInput = cursor
      ? {
          AND: [
            baseWhere,
            {
              OR: [
                { createdAt: { lt: cursor.at } },
                { createdAt: cursor.at, id: { lt: cursor.id } },
              ],
            },
          ],
        }
      : baseWhere;

    const [rows, total] = await Promise.all([
      this.prisma.reservation.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        select: this.reservationSelect(),
      }),
      this.prisma.reservation.count({ where: baseWhere }),
    ]);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];

    return {
      data: {
        items: page.map((row) => this.reservationListView(row)),
        nextCursor: hasMore && last ? encodePageCursor(last.createdAt, last.id) : null,
      },
      meta: { total },
    };
  }

  async reservationDetail(id: string) {
    const row = await this.prisma.reservation.findUnique({
      where: { id },
      select: {
        ...this.reservationSelect(),
        locationId: true,
        note: true,
        cancelReason: true,
        rejectReason: true,
        updatedAt: true,
        buyer: { select: { ...PARTY_SELECT, studentIdMasked: true } },
        seller: { select: { ...PARTY_SELECT, studentIdMasked: true } },
      },
    });
    if (!row) {
      throw new NotFoundException({ code: 'RESERVATION_NOT_FOUND', message: '预约不存在' });
    }
    return {
      data: {
        ...this.reservationListView(row),
        locationId: row.locationId,
        note: row.note,
        cancelReason: row.cancelReason,
        rejectReason: row.rejectReason,
        updatedAt: row.updatedAt.toISOString(),
      },
    };
  }
}
