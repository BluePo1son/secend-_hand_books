import { CampusVerificationStatus, User, UserStatus } from '@prisma/client';

export interface PublicUser {
  id: string;
  nickname: string;
  avatarKey: string;
  campusVerificationStatus: CampusVerificationStatus;
  status: UserStatus;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    nickname: user.nickname,
    avatarKey: user.avatarKey,
    campusVerificationStatus: user.campusVerificationStatus,
    status: user.status,
  };
}

