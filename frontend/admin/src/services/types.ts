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
export type VerificationMethod = 'INVITE' | 'MANUAL' | 'FAKE';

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
