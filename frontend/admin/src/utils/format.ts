import type { AdminRole, VerificationMethod, VerificationStatus } from '../services/types';

const STATUS_LABELS: Record<VerificationStatus, string> = {
  UNVERIFIED: '未认证',
  PENDING: '待审核',
  VERIFIED: '已通过',
  REJECTED: '已驳回',
};

const METHOD_LABELS: Record<VerificationMethod, string> = {
  INVITE: '邀请码',
  MANUAL: '文字说明',
  FAKE: '开发模拟',
  ROSTER: '学号名册',
};

const ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: '超级管理员',
  OPERATOR: '运营管理员',
};

export function formatAdminTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const milliseconds = Date.parse(iso);
  if (Number.isNaN(milliseconds)) {
    return '—';
  }
  const date = new Date(milliseconds + 8 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

export function verificationStatusLabel(status: VerificationStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function verificationMethodLabel(method: VerificationMethod): string {
  return METHOD_LABELS[method] ?? method;
}

export function adminRoleLabel(role: AdminRole): string {
  return ROLE_LABELS[role] ?? role;
}
