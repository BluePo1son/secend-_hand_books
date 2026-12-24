import { CampusVerificationStatus, User, UserStatus } from '@prisma/client';

export interface PublicUser {
  id: string;
  nickname: string;
  avatarKey: string;
  campusVerificationStatus: CampusVerificationStatus;
  status: UserStatus;
  /** Masked student ID shown only to the account owner, never to other users. */
  studentIdMasked: string | null;
  /** Completed deals as seller; included when cheaply available. */
  completedDeals?: number;
  /** ON_SALE listings owned by the user; included on /me for the profile task block. */
  onSaleCount?: number;
}

export function toPublicUser(
  user: User,
  extras: { completedDeals?: number; onSaleCount?: number } = {},
): PublicUser {
  return {
    id: user.id,
    nickname: user.nickname,
    avatarKey: user.avatarKey,
    campusVerificationStatus: user.campusVerificationStatus,
    status: user.status,
    studentIdMasked: user.studentIdMasked ?? null,
    ...(extras.completedDeals !== undefined ? { completedDeals: extras.completedDeals } : {}),
    ...(extras.onSaleCount !== undefined ? { onSaleCount: extras.onSaleCount } : {}),
  };
}
