import type {
  ApiClient,
  ApiRequestOptions,
  CampusVerificationStatus,
  PublicUser,
  RegisterAccountInput,
  StudentVerifyResult,
} from './api-client';

export const LISTING_CATEGORIES = [
  'TEXTBOOK',
  'EXAM_PREP',
  'LITERATURE',
  'REFERENCE',
] as const;
export type ListingCategory = (typeof LISTING_CATEGORIES)[number];

export const BOOK_CONDITIONS = [
  'BRAND_NEW',
  'LIKE_NEW_90',
  'LIKE_NEW_80',
  'GOOD_70',
  'FAIR_60_OR_BELOW',
] as const;
export type BookCondition = (typeof BOOK_CONDITIONS)[number];

export type ListingStatus =
  | 'ON_SALE'
  | 'RESERVATION_PENDING'
  | 'RESERVED'
  | 'SOLD'
  | 'DELISTED'
  | 'FORCE_DELISTED'
  | 'REMOVED';

export interface ReservationCardSnapshot {
  slotStart: string;
  slotEnd: string;
  locationName: string;
  note: string | null;
  status: string;
}

export type ConversationEntryKind = 'TEXT' | 'RESERVATION_CARD';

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
    author?: string;
    priceCents: number;
    status: ListingStatus;
    category: ListingCategory;
    coverPlaceholder: string;
    coverSource?: 'PLATFORM' | 'SELLER';
    coverImageKey?: string | null;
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
  cardSnapshot: ReservationCardSnapshot | Record<string, unknown> | null;
  createdAt: string;
}

export interface ConversationListResult {
  items: ConversationView[];
  nextCursor: string | null;
  totalUnread: number;
}

export interface ConversationEntriesResult {
  items: ConversationEntryView[];
  nextAfterId: string | null;
  hasMore: boolean;
  conversation: ConversationView;
}

export interface MarkReadResult {
  conversationId: string;
  lastReadEntryId: string;
  unreadCount: number;
}

export interface BookingSlot {
  start: string;
  end: string;
}

export interface BookingConfig {
  bookingDays: number;
  slotMinutes: number;
  dayStart: string;
  dayEnd: string;
  pendingTtlHours: number;
  timezone: string;
  generatedAt: string;
  slots: BookingSlot[];
}

export interface BookingLocation {
  id: string;
  name: string;
  enabled: boolean;
  sortOrder: number;
}

export type ReservationStatus =
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export type ReservationRole = 'buyer' | 'seller';
export type ReservationCancelActor = 'BUYER' | 'SELLER' | 'PLATFORM';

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
    author?: string;
    priceCents: number;
    status: ListingStatus;
    coverPlaceholder: string;
    coverSource?: 'PLATFORM' | 'SELLER';
    coverImageKey?: string | null;
  };
  counterpart: {
    id: string;
    nickname: string;
    avatarKey: string;
  };
  conversationId: string | null;
  canEnterConversation: boolean;
  actions: ReservationActions;
}

export interface CreateReservationInput {
  slotStart: string;
  locationId: string;
  note?: string;
}

export interface CreateReservationResult {
  reservation: ReservationView;
  conversationId: string;
  cardEntryId: string;
}

export interface MyReservationsResult {
  items: ReservationView[];
  nextCursor: string | null;
  role: ReservationRole;
  pendingCount: number;
}

export type ReasonCodeValue = 'FALSE_INFO' | 'PROHIBITED_BOOK' | 'FRAUD' | 'HARASSMENT' | 'OTHER';
export type ReportTargetType = 'LISTING' | 'USER' | 'MESSAGE';
export type ReportStatusValue = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED';
export type ScanStatusValue = 'PENDING' | 'PASSED' | 'FLAGGED';
export type AppealStatusValue = 'SUBMITTED' | 'UNDER_REVIEW' | 'ACCEPTED' | 'REJECTED';
export type EnforcementCaseStatusValue = 'ACTIVE' | 'REVOKED';
export type EnforcementCaseTypeValue = 'FORCE_DELIST' | 'PERMANENT_REMOVE';
export type RestorationStatusValue = 'ON_SALE' | 'FORCE_DELISTED';

export interface ReportView {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  reasonCode: ReasonCodeValue;
  detail: string;
  status: ReportStatusValue;
  scanStatus: ScanStatusValue;
  resolutionNote: string | null;
  createdAt: string;
  handledAt: string | null;
}

export interface ReportListResult {
  items: ReportView[];
  nextCursor: string | null;
  total: number;
}

export interface AppealView {
  id: string;
  caseId: string;
  appellantUserId: string;
  statement: string;
  evidenceRefs: string[];
  status: AppealStatusValue;
  scanStatus: ScanStatusValue;
  decisionNote: string | null;
  resultingStatus: RestorationStatusValue | null;
  createdAt: string;
  decidedAt: string | null;
  case: {
    id: string;
    caseType: EnforcementCaseTypeValue;
    status: EnforcementCaseStatusValue;
    reasonCode: ReasonCodeValue;
    listingId: string;
  };
  listing: {
    id: string;
    title: string;
    status: ListingStatus;
    priceCents: number;
    coverPlaceholder: string;
  coverSource?: 'PLATFORM' | 'SELLER';
  coverImageKey?: string | null;
  };
}

export interface EnforcementCaseView {
  id: string;
  listingId: string;
  caseType: EnforcementCaseTypeValue;
  status: EnforcementCaseStatusValue;
  reasonCode: ReasonCodeValue;
  reasonDetail: string;
  ruleBasis: string;
  evidenceRefs: string[];
  previousListingStatus: ListingStatus;
  createdAt: string;
  revokedAt: string | null;
  restorationStatus: RestorationStatusValue | null;
  listing: {
    id: string;
    title: string;
    priceCents: number;
    status: ListingStatus;
    coverPlaceholder: string;
  coverSource?: 'PLATFORM' | 'SELLER';
  coverImageKey?: string | null;
  };
  latestAppeal: AppealView | null;
}

export type VerificationDriver = 'invite' | 'manual' | 'fake' | string;
export type VerificationMethod = 'INVITE' | 'MANUAL' | 'FAKE';

export interface ListingSeller {
  id: string;
  nickname: string;
  avatarKey: string;
  verified: boolean;
  completedDeals: number;
}

export interface Listing {
  id: string;
  category: ListingCategory;
  title: string;
  /** 历史字段：作者已不作为填写项与展示项，接口不再返回。 */
  author?: string;
  originalPriceCents: number;
  priceCents: number;
  conditionLevel: BookCondition;
  conditionNote: string;
  status: ListingStatus;
  firstPublishedAt: string;
  createdAt: string;
  updatedAt: string;
  coverPlaceholder: string;
  coverSource?: 'PLATFORM' | 'SELLER';
  coverImageKey?: string | null;
  /** 卖家实拍图 key 列表（1–4 张，第一张为封面）；历史平台封面书目为空。 */
  imageKeys?: string[];
  seller: ListingSeller;
}

export interface ListingInput {
  category: ListingCategory;
  title: string;
  originalPriceCents: number;
  priceCents: number;
  conditionLevel: BookCondition;
  conditionNote: string;
  imageKeys: string[];
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface VerificationRecord {
  id: string;
  method: VerificationMethod;
  status: CampusVerificationStatus;
  decisionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export interface VerificationStatusResult {
  status: CampusVerificationStatus;
  driver: VerificationDriver;
  latest: VerificationRecord | null;
}

export interface InviteRedeemResult {
  status: 'VERIFIED';
  method: 'INVITE';
}

export interface VerificationSubmitResult {
  status: CampusVerificationStatus;
  method: VerificationMethod;
  verificationId: string;
}

export interface ListListingsQuery {
  category?: ListingCategory;
  cursor?: string;
  limit?: number;
}

function pagePath(path: string, query: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length > 0 ? `${path}?${parts.join('&')}` : path;
}

function listingPath(id: string): string {
  return `/listings/${encodeURIComponent(id)}`;
}

function conversationPath(id: string): string {
  return `/conversations/${encodeURIComponent(id)}`;
}

function reservationPath(id: string): string {
  return `/reservations/${encodeURIComponent(id)}`;
}

function optionalReason(reason?: string): { reason: string } | undefined {
  const trimmed = reason?.trim();
  return trimmed ? { reason: trimmed } : undefined;
}

export function createApiService(client: ApiClient) {
  const request = client.request.bind(client);

  return {
    getToken: (): string | null => client.getToken(),
    getMe: (): Promise<PublicUser> => client.getMe(),
    verifyStudentId: (studentId: string): Promise<StudentVerifyResult> =>
      client.verifyStudentId(studentId),
    registerAccount: (input: RegisterAccountInput) => client.registerAccount(input),
    loginWithPassword: (studentId: string, password: string) =>
      client.loginWithPassword(studentId, password),
    updateMe: (input: { nickname?: string; avatarKey?: string }): Promise<PublicUser> =>
      client.updateMe(input),
    changePassword: (input: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }): Promise<void> => client.changePassword(input),
    /** @deprecated Legacy fixture adapter; student pages use loginWithPassword. */
    loginWithWechatCode: (code: string) => client.loginWithWechatCode(code),
    logout: (): Promise<void> => client.logout(),

    getVerificationStatus(): Promise<VerificationStatusResult> {
      return request<VerificationStatusResult>('GET', '/verification/status', { auth: true });
    },

    redeemInviteCode(code: string): Promise<InviteRedeemResult> {
      return request<InviteRedeemResult>('POST', '/verification/invite-codes/redeem', {
        auth: true,
        data: { code: code.trim() },
      });
    },

    submitVerification(statement?: string): Promise<VerificationSubmitResult> {
      const data = statement === undefined ? {} : { statement: statement.trim() };
      return request<VerificationSubmitResult>('POST', '/verification/submissions', {
        auth: true,
        data,
      });
    },

    listListings(query: ListListingsQuery = {}): Promise<PageResult<Listing>> {
      const path = pagePath('/listings', {
        category: query.category,
        cursor: query.cursor,
        limit: query.limit ?? 20,
      });
      return request<PageResult<Listing>>('GET', path, { auth: true });
    },

    searchListings(query: string, cursor?: string, limit = 20): Promise<PageResult<Listing>> {
      const path = pagePath('/search', { q: query, cursor, limit });
      return request<PageResult<Listing>>('GET', path, { auth: true });
    },

    getListing(id: string): Promise<Listing> {
      return request<Listing>('GET', listingPath(id), { auth: true });
    },

    createListing(input: ListingInput, idempotencyKey: string): Promise<Listing> {
      const options: ApiRequestOptions = {
        auth: true,
        data: input,
        headers: { 'Idempotency-Key': idempotencyKey },
      };
      return request<Listing>('POST', '/listings', options);
    },

    updateListing(id: string, input: Partial<ListingInput>): Promise<Listing> {
      return request<Listing>('PUT', listingPath(id), { auth: true, data: input });
    },

    delistListing(id: string): Promise<Listing> {
      return request<Listing>('POST', `${listingPath(id)}/delist`, { auth: true });
    },

    relistListing(id: string): Promise<Listing> {
      return request<Listing>('POST', `${listingPath(id)}/relist`, { auth: true });
    },

    listMyListings(cursor?: string, limit = 20): Promise<PageResult<Listing>> {
      const path = pagePath('/me/listings', { cursor, limit });
      return request<PageResult<Listing>>('GET', path, { auth: true });
    },

    openConversation(listingId: string): Promise<ConversationView> {
      return request<ConversationView>('POST', `${listingPath(listingId)}/conversations`, {
        auth: true,
      });
    },

    async listConversations(cursor?: string, limit = 20): Promise<ConversationListResult> {
      const path = pagePath('/conversations', { cursor, limit });
      const result = await client.requestWithMeta<
        PageResult<ConversationView>,
        { totalUnread?: number } | undefined
      >('GET', path, { auth: true });
      return {
        items: result.data.items,
        nextCursor: result.data.nextCursor,
        totalUnread:
          typeof result.meta?.totalUnread === 'number' ? result.meta.totalUnread : 0,
      };
    },

    async listConversationEntries(
      conversationId: string,
      afterId?: string,
      limit = 100,
    ): Promise<ConversationEntriesResult> {
      const path = pagePath(`${conversationPath(conversationId)}/entries`, {
        afterId,
        limit,
      });
      const result = await client.requestWithMeta<
        { items: ConversationEntryView[]; nextAfterId: string | null; hasMore: boolean },
        { conversation: ConversationView }
      >('GET', path, { auth: true });
      return {
        items: result.data.items,
        nextAfterId: result.data.nextAfterId,
        hasMore: result.data.hasMore,
        conversation: result.meta.conversation,
      };
    },

    sendMessage(
      conversationId: string,
      body: string,
      clientMessageId: string,
    ): Promise<ConversationEntryView> {
      return request<ConversationEntryView>(
        'POST',
        `${conversationPath(conversationId)}/messages`,
        { auth: true, data: { body: body.trim(), clientMessageId } },
      );
    },

    markConversationRead(
      conversationId: string,
      lastReadEntryId: string,
    ): Promise<MarkReadResult> {
      return request<MarkReadResult>('POST', `${conversationPath(conversationId)}/read`, {
        auth: true,
        data: { lastReadEntryId },
      });
    },

    getBookingConfig(): Promise<BookingConfig> {
      return request<BookingConfig>('GET', '/config/booking', { auth: true });
    },

    async listBookingLocations(): Promise<BookingLocation[]> {
      const result = await request<{ items: BookingLocation[] }>('GET', '/locations', { auth: true });
      return result.items.filter((location) => location.enabled === true);
    },

    createReservation(
      listingId: string,
      input: CreateReservationInput,
      idempotencyKey: string,
    ): Promise<CreateReservationResult> {
      const data: { slotStart: string; locationId: string; note?: string } = {
        slotStart: input.slotStart,
        locationId: input.locationId,
      };
      const trimmedNote = input.note?.trim();
      if (trimmedNote) {
        data.note = trimmedNote;
      }
      return request<CreateReservationResult>(
        'POST',
        `${listingPath(listingId)}/reservations`,
        {
          auth: true,
          data,
          headers: { 'Idempotency-Key': idempotencyKey },
        },
      );
    },

    async listMyReservations(
      role: ReservationRole,
      cursor?: string,
      limit = 20,
    ): Promise<MyReservationsResult> {
      const path = pagePath('/me/reservations', { role, cursor, limit });
      const result = await client.requestWithMeta<
        PageResult<ReservationView>,
        { role?: ReservationRole; pendingCount?: number } | undefined
      >('GET', path, { auth: true });
      return {
        items: result.data.items,
        nextCursor: result.data.nextCursor,
        role: result.meta?.role === 'seller' ? 'seller' : 'buyer',
        pendingCount:
          typeof result.meta?.pendingCount === 'number' ? result.meta.pendingCount : 0,
      };
    },

    getReservation(id: string): Promise<ReservationView> {
      return request<ReservationView>('GET', reservationPath(id), { auth: true });
    },

    acceptReservation(id: string): Promise<ReservationView> {
      return request<ReservationView>('POST', `${reservationPath(id)}/accept`, { auth: true });
    },

    rejectReservation(id: string, reason?: string): Promise<ReservationView> {
      const data = optionalReason(reason);
      return request<ReservationView>('POST', `${reservationPath(id)}/reject`, {
        auth: true,
        ...(data ? { data } : {}),
      });
    },

    cancelReservation(id: string, reason?: string): Promise<ReservationView> {
      const data = optionalReason(reason);
      return request<ReservationView>('POST', `${reservationPath(id)}/cancel`, {
        auth: true,
        ...(data ? { data } : {}),
      });
    },

    completeReservation(id: string): Promise<ReservationView> {
      return request<ReservationView>('POST', `${reservationPath(id)}/complete`, { auth: true });
    },

    createReport(
      input: { targetType: ReportTargetType; targetId: string; reasonCode: ReasonCodeValue; detail: string },
      idempotencyKey: string,
    ): Promise<ReportView> {
      return request<ReportView>('POST', '/reports', {
        auth: true,
        data: {
          targetType: input.targetType,
          targetId: input.targetId.trim(),
          reasonCode: input.reasonCode,
          detail: input.detail.trim(),
        },
        headers: { 'Idempotency-Key': idempotencyKey },
      });
    },

    async listMyReports(cursor?: string, limit = 20): Promise<ReportListResult> {
      const path = pagePath('/me/reports', { cursor, limit });
      const result = await client.requestWithMeta<
        { items: ReportView[]; nextCursor: string | null },
        { total?: number } | undefined
      >('GET', path, { auth: true });
      return {
        items: result.data.items,
        nextCursor: result.data.nextCursor,
        total: typeof result.meta?.total === 'number' ? result.meta.total : result.data.items.length,
      };
    },

    listMyEnforcementCases(
      cursor?: string,
      limit = 20,
      status?: EnforcementCaseStatusValue,
    ): Promise<PageResult<EnforcementCaseView>> {
      return request<PageResult<EnforcementCaseView>>(
        'GET',
        pagePath('/me/enforcement-cases', { cursor, limit, status }),
        { auth: true },
      );
    },

    getMyEnforcementCase(id: string): Promise<EnforcementCaseView> {
      return request<EnforcementCaseView>(
        'GET',
        `/me/enforcement-cases/${encodeURIComponent(id)}`,
        { auth: true },
      );
    },

    createAppeal(
      caseId: string,
      input: { statement: string; evidenceRefs: string[] },
    ): Promise<AppealView> {
      const statement = input.statement.trim();
      const data: { statement: string; evidenceRefs?: string[] } = { statement };
      if (input.evidenceRefs.length > 0) {
        data.evidenceRefs = input.evidenceRefs;
      }
      return request<AppealView>(
        'POST',
        `/enforcement-cases/${encodeURIComponent(caseId)}/appeals`,
        { auth: true, data },
      );
    },

    listMyAppeals(cursor?: string, limit = 20): Promise<PageResult<AppealView>> {
      return request<PageResult<AppealView>>(
        'GET',
        pagePath('/me/appeals', { cursor, limit }),
        { auth: true },
      );
    },
  };
}

export type ApiService = ReturnType<typeof createApiService>;
