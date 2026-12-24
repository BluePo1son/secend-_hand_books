export type AdminRole = 'SUPER_ADMIN' | 'OPERATOR';

export interface AdminUser {
  id: string;
  username: string;
  role: AdminRole;
}

export interface LoginResult {
  admin: AdminUser;
  expiresAt: string;
}

export type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
export type VerificationMethod = 'INVITE' | 'MANUAL' | 'FAKE' | 'ROSTER';

export interface VerificationUser {
  id: string;
  nickname: string;
  campusVerificationStatus: VerificationStatus;
  status: 'ACTIVE' | 'BANNED';
}

export interface VerificationItem {
  id: string;
  userId: string;
  method: VerificationMethod;
  status: VerificationStatus;
  statement: string | null;
  decisionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewedByAdminId: string | null;
  user: VerificationUser;
}

export interface VerificationReviewResult {
  id: string;
  status: VerificationStatus;
  decisionReason: string | null;
}

export interface InviteCodeItem {
  id: string;
  batchLabel: string;
  expiresAt: string;
  maxUses: number;
  usedCount: number;
  enabled: boolean;
  createdAt: string;
}

export interface CreatedInviteCode extends InviteCodeItem {
  /** Plaintext is returned only once by the creation endpoint and is never persisted. */
  code: string;
}

export interface CreateInviteCodeInput {
  batchLabel: string;
  expiresAt: string;
  maxUses: number;
}

export interface LocationItem {
  id: string;
  name: string;
  enabled: boolean;
  sortOrder: number;
}

export interface CreateLocationInput {
  name: string;
  enabled: boolean;
  sortOrder: number;
}

export type UpdateLocationInput = Partial<CreateLocationInput>;

export interface BookingSettings {
  bookingDays: number;
  slotMinutes: number;
  dayStart: string;
  dayEnd: string;
  pendingTtlHours: number;
}

export type GovReasonCode = 'FALSE_INFO' | 'PROHIBITED_BOOK' | 'FRAUD' | 'HARASSMENT' | 'OTHER';
export type GovReportTargetType = 'LISTING' | 'USER' | 'MESSAGE';
export type GovReportStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED';
export type GovScanStatus = 'PENDING' | 'PASSED' | 'FLAGGED';
export type GovAppealStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'ACCEPTED' | 'REJECTED';
export type GovCaseType = 'FORCE_DELIST' | 'PERMANENT_REMOVE';
export type GovCaseStatus = 'ACTIVE' | 'REVOKED';
export type GovRestorationStatus = 'ON_SALE' | 'FORCE_DELISTED';

export interface AdminPublicUserSummary {
  id: string;
  nickname: string;
  status: 'ACTIVE' | 'BANNED';
}

export interface AdminReportTarget {
  type: GovReportTargetType;
  id: string;
  listing?: { id: string; title: string; status: string; sellerId: string } | null;
  user?: AdminPublicUserSummary | null;
  message?: {
    id: string;
    conversationId: string;
    actorUserId: string;
    kind: string;
    body: string | null;
    createdAt: string;
  } | null;
}

export interface AdminReportItem {
  id: string;
  targetType: GovReportTargetType;
  targetId: string;
  reasonCode: GovReasonCode;
  detail: string;
  status: GovReportStatus;
  scanStatus: GovScanStatus;
  resolutionNote: string | null;
  createdAt: string;
  handledAt: string | null;
  reporter: { id: string; nickname: string } | null;
  handledByAdminId: string | null;
  target: AdminReportTarget;
  needsPriorityReview: boolean;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface AdminPage<T> extends CursorPage<T> {
  total: number;
}

export type AuditLogPage = CursorPage<AuditLogItem>;

export interface AdminAppealCase {
  id: string;
  listingId: string;
  caseType: GovCaseType;
  status: GovCaseStatus;
  reasonCode: GovReasonCode;
  reasonDetail: string;
  ruleBasis: string;
  evidenceRefs: string[];
  previousListingStatus: string;
  createdByAdminId: string;
  createdAt: string;
  revokedByAdminId?: string | null;
  revokedAt: string | null;
  restorationStatus: GovRestorationStatus | null;
}

export interface AdminAppealItem {
  id: string;
  caseId: string;
  appellantUserId: string;
  statement: string;
  evidenceRefs: string[];
  status: GovAppealStatus;
  scanStatus: GovScanStatus;
  decisionNote: string | null;
  resultingStatus: GovRestorationStatus | null;
  createdAt: string;
  decidedAt: string | null;
  appellant: AdminPublicUserSummary;
  needsPriorityReview: boolean;
  case: AdminAppealCase;
  listing: { id: string; title: string; status: string; priceCents: number; coverPlaceholder: string };
}

export interface AdminEnforcementCase {
  id: string;
  listingId: string;
  caseType: GovCaseType;
  status: GovCaseStatus;
  reasonCode: GovReasonCode;
  reasonDetail: string;
  ruleBasis: string;
  evidenceRefs: string[];
  previousListingStatus: string;
  createdAt: string;
  revokedAt: string | null;
  restorationStatus: GovRestorationStatus | null;
  listing: { id: string; title: string; status: string; priceCents: number; coverPlaceholder: string };
  cancelledReservationId?: string | null;
}

export interface EnforcementFieldsInput {
  reasonCode: GovReasonCode;
  reasonDetail: string;
  ruleBasis: string;
  evidenceRefs: string[];
}

export interface BanUserResult {
  user: AdminPublicUserSummary;
  alreadyBanned: boolean;
  affectedCases: AdminEnforcementCase[];
  affectedListingIds: string[];
}

export interface UnbanUserResult {
  user: AdminPublicUserSummary;
  alreadyActive: boolean;
  restoredListingIds: string[];
}

export interface AuditLogItem {
  id: string;
  actorType: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata: unknown;
  requestId: string | null;
  createdAt: string;
}

export type AdminListingStatus =
  | 'ON_SALE'
  | 'RESERVATION_PENDING'
  | 'RESERVED'
  | 'SOLD'
  | 'DELISTED'
  | 'FORCE_DELISTED'
  | 'REMOVED';

export type AdminListingCategory = 'TEXTBOOK' | 'EXAM_PREP' | 'LITERATURE' | 'REFERENCE';
export type AdminConditionLevel =
  | 'BRAND_NEW'
  | 'LIKE_NEW_90'
  | 'LIKE_NEW_80'
  | 'GOOD_70'
  | 'FAIR_60_OR_BELOW';
export type AdminUserStatus = 'ACTIVE' | 'BANNED';
export type AdminReservationStatus =
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';
export type AdminActorType = 'ADMIN' | 'USER' | 'SYSTEM';
export type AdminCancelActor = 'BUYER' | 'SELLER' | 'PLATFORM';

export interface AdminListingSeller {
  id: string;
  nickname: string;
  status: AdminUserStatus;
  campusVerificationStatus: VerificationStatus;
}

export interface AdminListingCaseSummary {
  id: string;
  caseType: GovCaseType;
  createdAt: string;
}

export interface AdminListingReservationSummary {
  id: string;
  status: AdminReservationStatus;
  slotStart: string;
}

export interface AdminListingItem {
  id: string;
  title: string;
  category: AdminListingCategory;
  conditionLevel: AdminConditionLevel;
  originalPriceCents: number;
  priceCents: number;
  status: AdminListingStatus;
  coverSource: 'PLATFORM' | 'SELLER';
  coverImageUrl: string | null;
  imageCount: number;
  seller: AdminListingSeller;
  latestActiveCase: AdminListingCaseSummary | null;
  activeReservation: AdminListingReservationSummary | null;
  openReportCount: number;
  createdAt: string;
  updatedAt: string;
  firstPublishedAt: string;
}

export interface AdminListingCase {
  id: string;
  caseType: GovCaseType;
  status: GovCaseStatus;
  reasonCode: GovReasonCode;
  reasonDetail: string;
  ruleBasis: string;
  evidenceRefs: string[];
  previousListingStatus: string;
  createdByAdminId: string;
  createdAt: string;
  revokedByAdminId: string | null;
  revokedAt: string | null;
  restorationStatus: GovRestorationStatus | null;
}

export interface AdminListingReservationRow {
  id: string;
  status: AdminReservationStatus;
  buyer: { id: string; nickname: string };
  slotStart: string;
  slotEnd: string;
  locationNameSnapshot: string;
  createdAt: string;
  confirmationDeadline: string;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: AdminCancelActor | null;
}

export interface AdminListingReportRow {
  id: string;
  reasonCode: GovReasonCode;
  status: GovReportStatus;
  scanStatus: GovScanStatus;
  createdAt: string;
  handledAt: string | null;
}

export interface AdminListingDetail extends AdminListingItem {
  conditionNote: string;
  images: string[];
  cases: AdminListingCase[];
  reservations: AdminListingReservationRow[];
  reports: AdminListingReportRow[];
}

export interface AdminUserCounts {
  listings: number;
  onSaleListings: number;
  reportsMade: number;
  reportsAgainst: number;
  appealsMade: number;
}

export interface AdminUserItem {
  id: string;
  nickname: string;
  studentIdMasked: string | null;
  status: AdminUserStatus;
  bannedAt: string | null;
  bannedReason: string | null;
  campusVerificationStatus: VerificationStatus;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
  counts: AdminUserCounts;
}

export interface AdminUserEnforcementCaseRow {
  id: string;
  listingId: string;
  listingTitle: string;
  caseType: GovCaseType;
  status: GovCaseStatus;
  reasonCode: GovReasonCode;
  createdAt: string;
  revokedAt: string | null;
  restorationStatus: GovRestorationStatus | null;
}

export interface AdminUserAppealRow {
  id: string;
  caseId: string;
  status: GovAppealStatus;
  createdAt: string;
  decidedAt: string | null;
  resultingStatus: GovRestorationStatus | null;
}

export interface AdminUserDetail extends AdminUserItem {
  verification: {
    id: string;
    method: VerificationMethod;
    status: VerificationStatus;
    submittedAt: string;
    reviewedAt: string | null;
    decisionReason: string | null;
  } | null;
  counts: AdminUserCounts & {
    listingsByStatus: Record<AdminListingStatus, number>;
    reservationsAsBuyer: number;
    reservationsAsSeller: number;
    activeCases: number;
  };
  enforcementCases: AdminUserEnforcementCaseRow[];
  appeals: AdminUserAppealRow[];
}

export interface AdminReservationParty {
  id: string;
  nickname: string;
  status: AdminUserStatus;
  studentIdMasked?: string | null;
}

export interface AdminReservationListing {
  id: string;
  title: string;
  status: AdminListingStatus;
  priceCents: number;
  coverSource: 'PLATFORM' | 'SELLER';
  coverImageUrl: string | null;
}

export interface AdminReservationItem {
  id: string;
  status: AdminReservationStatus;
  slotStart: string;
  slotEnd: string;
  locationNameSnapshot: string;
  confirmationDeadline: string;
  respondedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: AdminCancelActor | null;
  createdAt: string;
  buyer: AdminReservationParty;
  seller: AdminReservationParty;
  listing: AdminReservationListing;
}

export interface AdminReservationDetail extends AdminReservationItem {
  locationId: string;
  note: string;
  cancelReason: string | null;
  rejectReason: string | null;
  updatedAt: string;
  buyer: AdminReservationParty & { studentIdMasked: string | null };
  seller: AdminReservationParty & { studentIdMasked: string | null };
}

export interface AdminOverviewTotals {
  users: { total: number; active: number; banned: number; verified: number; pendingVerification: number; newInRange: number };
  listings: {
    total: number;
    onSale: number;
    reservationPending: number;
    reserved: number;
    sold: number;
    delisted: number;
    forceDelisted: number;
    removed: number;
    newInRange: number;
  };
  reservations: {
    total: number;
    pendingConfirmation: number;
    confirmed: number;
    completed: number;
    rejected: number;
    cancelled: number;
    expired: number;
    newInRange: number;
  };
  reports: { open: number; inReview: number; resolved: number; dismissed: number; flaggedPending: number };
  appeals: { submitted: number; underReview: number; accepted: number; rejected: number };
  enforcementCases: { activeForceDelist: number; activePermanentRemove: number; revoked: number };
}

export interface AdminOverviewTrendPoint {
  date: string;
  newUsers: number;
  newListings: number;
  newReservations: number;
  completedReservations: number;
  newReports: number;
  resolvedReports: number;
  decidedAppeals: number;
}

export interface AdminOverview {
  generatedAt: string;
  timezone: string;
  range: { from: string; to: string };
  totals: AdminOverviewTotals;
  todos: {
    pendingVerifications: number;
    openReports: number;
    flaggedPendingReports: number;
    pendingAppeals: number;
  };
  trend: AdminOverviewTrendPoint[];
}

export interface AuditLogQueryParams {
  targetType?: string;
  actorType?: AdminActorType;
  actorId?: string;
  action?: string;
  keyword?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export interface AuditExportParams {
  targetType?: string;
  actorType?: AdminActorType;
  actorId?: string;
  action?: string;
  keyword?: string;
  from: string;
  to: string;
}
