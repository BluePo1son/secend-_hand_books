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
