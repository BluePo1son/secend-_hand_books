import type {
  ApiClient,
  ApiRequestOptions,
  CampusVerificationStatus,
  PublicUser,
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
  author: string;
  originalPriceCents: number;
  priceCents: number;
  conditionLevel: BookCondition;
  conditionNote: string;
  status: ListingStatus;
  firstPublishedAt: string;
  createdAt: string;
  updatedAt: string;
  coverPlaceholder: string;
  seller: ListingSeller;
}

export interface ListingInput {
  category: ListingCategory;
  title: string;
  author: string;
  originalPriceCents: number;
  priceCents: number;
  conditionLevel: BookCondition;
  conditionNote: string;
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

export function createApiService(client: ApiClient) {
  const request = client.request.bind(client);

  return {
    getToken: (): string | null => client.getToken(),
    getMe: (): Promise<PublicUser> => client.getMe(),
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
  };
}

export type ApiService = ReturnType<typeof createApiService>;
