import type {
  AdminAppealItem,
  AdminReportItem,
  AdminRole,
  EnforcementFieldsInput,
  GovAppealStatus,
  GovCaseStatus,
  GovCaseType,
  GovReasonCode,
  GovReportStatus,
  GovReportTargetType,
  GovRestorationStatus,
  GovScanStatus,
} from '../services/types';

export interface GovernanceUserTarget {
  id: string;
  nickname?: string;
  status?: 'ACTIVE' | 'BANNED';
  source: string;
}
let governanceUserTarget: GovernanceUserTarget | null = null;
export function setGovernanceUserTarget(target: GovernanceUserTarget | null): void {
  governanceUserTarget = target;
}
export function getGovernanceUserTarget(): GovernanceUserTarget | null {
  return governanceUserTarget;
}
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const GOV_REASON_OPTIONS: { value: GovReasonCode; label: string }[] = [
  { value: 'FALSE_INFO', label: '虚假信息' },
  { value: 'PROHIBITED_BOOK', label: '违禁书刊' },
  { value: 'FRAUD', label: '诈骗' },
  { value: 'HARASSMENT', label: '骚扰' },
  { value: 'OTHER', label: '其他' },
];
export const GOV_TARGET_OPTIONS: { value: GovReportTargetType; label: string }[] = [
  { value: 'LISTING', label: '书目' },
  { value: 'USER', label: '用户' },
  { value: 'MESSAGE', label: '消息' },
];
const REASON: Record<string, string> = Object.fromEntries(GOV_REASON_OPTIONS.map((o) => [o.value, o.label]));
const TARGET: Record<string, string> = Object.fromEntries(GOV_TARGET_OPTIONS.map((o) => [o.value, o.label]));
const REPORT: Record<string, string> = { OPEN: '待处理', IN_REVIEW: '复核中', RESOLVED: '已处理', DISMISSED: '不成立' };
const SCAN: Record<string, string> = { PENDING: '待扫描', PASSED: '已通过', FLAGGED: '建议优先复核' };
const APPEAL: Record<string, string> = { SUBMITTED: '已提交', UNDER_REVIEW: '复核中', ACCEPTED: '已通过', REJECTED: '已驳回' };
const CASE_TYPE: Record<string, string> = { FORCE_DELIST: '强制下架', PERMANENT_REMOVE: '永久移除' };
const CASE_STATUS: Record<string, string> = { ACTIVE: '生效中', REVOKED: '已撤销' };
const RESTORE: Record<string, string> = { ON_SALE: '恢复在售', FORCE_DELISTED: '恢复为强制下架（整改）' };

export const govReasonLabel = (v: string) => REASON[v] ?? v;
export const govTargetLabel = (v: string) => TARGET[v] ?? v;
export const govReportStatusLabel = (v: GovReportStatus | string) => REPORT[v] ?? v;
export const govScanStatusLabel = (v: GovScanStatus | string) => SCAN[v] ?? v;
export const govAppealStatusLabel = (v: GovAppealStatus | string) => APPEAL[v] ?? v;
export const govCaseTypeLabel = (v: GovCaseType | string) => CASE_TYPE[v] ?? v;
export const govCaseStatusLabel = (v: GovCaseStatus | string) => CASE_STATUS[v] ?? v;
export const govRestorationLabel = (v: GovRestorationStatus | null | undefined) => (v ? RESTORE[v] ?? v : '—');

export function isSuperAdmin(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}
export function canPermanentlyRemove(role: AdminRole): boolean {
  return isSuperAdmin(role);
}
export function canDecideAppeal(role: AdminRole, decision: 'ACCEPTED' | 'REJECTED'): boolean {
  return decision === 'REJECTED' || isSuperAdmin(role);
}
export function canBanUsers(role: AdminRole): boolean {
  return isSuperAdmin(role);
}

export function charCount(value: string): number {
  return Array.from(value.trim()).length;
}
export function parseEvidenceLines(text: string): { ok: true; items: string[] } | { ok: false; message: string } {
  const items = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (items.length > 10) return { ok: false, message: '证据文本引用最多 10 条' };
  if (items.some((item) => Array.from(item).length > 500)) return { ok: false, message: '每条证据文本引用最多 500 字' };
  return { ok: true, items };
}

export function validateResolutionNote(note: string): { ok: boolean; value: string; message: string } {
  const value = note.trim();
  const len = Array.from(value).length;
  if (len < 1 || len > 500) return { ok: false, value, message: '处理结论需为 1–500 个字符' };
  return { ok: true, value, message: '' };
}

export interface EnforcementFormInput {
  reasonCode: string;
  reasonDetail: string;
  ruleBasis: string;
  evidenceText: string;
}
export function validateEnforcementFields(input: EnforcementFormInput):
  | { ok: true; value: EnforcementFieldsInput }
  | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!GOV_REASON_OPTIONS.some((o) => o.value === input.reasonCode)) errors.reasonCode = '请选择原因类别';
  const reasonDetail = input.reasonDetail.trim();
  const rLen = Array.from(reasonDetail).length;
  if (rLen < 1 || rLen > 1000) errors.reasonDetail = '具体原因需为 1–1000 个字符';
  const ruleBasis = input.ruleBasis.trim();
  const bLen = Array.from(ruleBasis).length;
  if (bLen < 1 || bLen > 500) errors.ruleBasis = '规则依据需为 1–500 个字符';
  const refs = parseEvidenceLines(input.evidenceText);
  if (!refs.ok) errors.evidenceText = refs.message;
  if (Object.keys(errors).length > 0 || !refs.ok) return { ok: false, errors };
  return {
    ok: true,
    value: {
      reasonCode: input.reasonCode as GovReasonCode,
      reasonDetail,
      ruleBasis,
      evidenceRefs: refs.items,
    },
  };
}

export function validateDecisionForm(input: {
  decision: 'ACCEPTED' | 'REJECTED';
  decisionNote: string;
  restorationStatus?: GovRestorationStatus;
  role: AdminRole;
}): { ok: boolean; value?: { decision: 'ACCEPTED' | 'REJECTED'; decisionNote: string; restorationStatus?: GovRestorationStatus }; message: string } {
  if (!canDecideAppeal(input.role, input.decision)) return { ok: false, message: '仅超级管理员可接受申诉并执行恢复；OPERATOR 只能驳回' };
  const note = validateResolutionNote(input.decisionNote);
  if (!note.ok) return { ok: false, message: note.message };
  if (input.decision === 'ACCEPTED') {
    if (input.restorationStatus !== 'ON_SALE' && input.restorationStatus !== 'FORCE_DELISTED') {
      return { ok: false, message: '接受申诉必须选择恢复为在售或恢复为强制下架（需整改）' };
    }
    return { ok: true, message: '', value: { decision: 'ACCEPTED', decisionNote: note.value, restorationStatus: input.restorationStatus } };
  }
  return { ok: true, message: '', value: { decision: 'REJECTED', decisionNote: note.value } };
}

export function validateUserUuid(raw: string): { ok: boolean; value: string; message: string } {
  const value = raw.trim().toLowerCase();
  const ok = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
  return { ok, value, message: ok ? '' : '请输入有效的用户 UUID（可从举报目标或申诉人摘要进入）' };
}

export function metadataSummary(metadata: unknown): string {
  if (metadata === null || metadata === undefined) return '—';
  if (typeof metadata === 'string') return metadata;
  try {
    return JSON.stringify(metadata, null, 2) ?? String(metadata);
  } catch {
    return String(metadata);
  }
}

export function reportTargetSummary(report: AdminReportItem): string {
  const target = report.target;
  if (target?.listing) return `书目《${target.listing.title}》 · ${target.listing.status}`;
  if (target?.user) return `用户 ${target.user.nickname} · ${target.user.status}`;
  if (target?.message) return `消息 #${target.message.id} · ${target.message.kind} · 发送者 ${target.message.actorUserId}`;
  return `${govTargetLabel(report.targetType)} ${report.targetId}（目标当前不可用）`;
}

export function appealListingSummary(appeal: AdminAppealItem): string {
  return `${appeal.listing?.title ?? '书目'} · 当前 ${appeal.listing?.status ?? '—'} · 处置 ${govCaseTypeLabel(appeal.case.caseType)}/${govCaseStatusLabel(appeal.case.status)}`;
}
