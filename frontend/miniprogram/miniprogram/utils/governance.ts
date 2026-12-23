import { ApiError } from '../services/api-client';
import type {
  AppealView, EnforcementCaseView, ReasonCodeValue, ReportTargetType, ReportView, ScanStatusValue,
} from '../services/api';
import { formatApiError } from './errors';
import { formatPrice, getStatusLabel } from './format';
import { formatShanghaiClock, formatShanghaiDate } from './reservation';

export const REASON_OPTIONS: readonly { value: ReasonCodeValue; label: string }[] = [
  { value: 'FALSE_INFO', label: '虚假信息' },
  { value: 'PROHIBITED_BOOK', label: '违禁书刊' },
  { value: 'FRAUD', label: '诈骗' },
  { value: 'HARASSMENT', label: '骚扰' },
  { value: 'OTHER', label: '其他' },
];
const REASON_LABELS: Record<string, string> = Object.fromEntries(REASON_OPTIONS.map((o) => [o.value, o.label]));
const TARGET_LABELS: Record<string, string> = { LISTING: '书目', USER: '用户', MESSAGE: '消息' };
const REPORT_STATUS: Record<string, string> = { OPEN: '待处理', IN_REVIEW: '复核中', RESOLVED: '已处理', DISMISSED: '不成立' };
const SCAN_STATUS: Record<string, string> = { PENDING: '待扫描', PASSED: '已通过', FLAGGED: '建议人工优先复核' };
const APPEAL_STATUS: Record<string, string> = { SUBMITTED: '已提交', UNDER_REVIEW: '复核中', ACCEPTED: '已通过', REJECTED: '已驳回' };
const CASE_TYPE: Record<string, string> = { FORCE_DELIST: '强制下架', PERMANENT_REMOVE: '永久移除' };
const CASE_STATUS: Record<string, string> = { ACTIVE: '生效中', REVOKED: '已撤销' };
const RESTORATION: Record<string, string> = { ON_SALE: '恢复在售', FORCE_DELISTED: '恢复为强制下架（需整改）' };

export const labelReasonCode = (v: string) => REASON_LABELS[v] ?? v;
export const labelTargetType = (v: string) => TARGET_LABELS[v] ?? v;
export const labelReportStatus = (v: string) => REPORT_STATUS[v] ?? v;
export const labelScanStatus = (v: string) => SCAN_STATUS[v] ?? v;
export const labelAppealStatus = (v: string) => APPEAL_STATUS[v] ?? v;
export const labelCaseType = (v: string) => CASE_TYPE[v] ?? v;
export const labelCaseStatus = (v: string) => CASE_STATUS[v] ?? v;
export const labelRestoration = (v: string | null | undefined) => (v ? RESTORATION[v] ?? v : '—');
export const scanStatusHint = (v: ScanStatusValue) =>
  v === 'FLAGGED' ? '仅提示运营优先复核，不代表违规结论或处罚'
  : v === 'PASSED' ? '异步内容扫描已通过'
  : '已受理，等待异步内容扫描（不影响业务状态）';
export const evidenceFilesNote = '仅支持文本引用，不上传附件，不自动打开链接。';

export function charCount(value: string): number { return Array.from(value.trim()).length; }
export function validateReportForm(input: { targetType: string; targetId: string; reasonCode: string; detail: string }):
  | { ok: true; payload: { targetType: ReportTargetType; targetId: string; reasonCode: ReasonCodeValue; detail: string }; detailLength: number }
  | { ok: false; field: 'target' | 'reason' | 'detail'; message: string } {
  if (!['LISTING', 'USER', 'MESSAGE'].includes(input.targetType) || !input.targetId.trim()) {
    return { ok: false, field: 'target', message: '举报目标缺失或类型无效，无法提交举报' };
  }
  if (!REASON_OPTIONS.some((o) => o.value === input.reasonCode)) {
    return { ok: false, field: 'reason', message: '请选择举报原因' };
  }
  const detail = input.detail.trim();
  const length = Array.from(detail).length;
  if (length > 500) return { ok: false, field: 'detail', message: '举报说明最多 500 个字符' };
  return {
    ok: true,
    payload: { targetType: input.targetType as ReportTargetType, targetId: input.targetId.trim(), reasonCode: input.reasonCode as ReasonCodeValue, detail },
    detailLength: length,
  };
}

export function parseEvidenceLines(text: string): { ok: true; items: string[] } | { ok: false; message: string } {
  const items = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (items.length > 10) return { ok: false, message: '文本引用最多 10 条，每条最多 500 字' };
  if (items.some((item) => Array.from(item).length > 500)) return { ok: false, message: '每条文本引用最多 500 字' };
  return { ok: true, items };
}
export function validateAppealForm(statement: string, evidenceText: string):
  | { ok: true; statement: string; evidenceRefs: string[] }
  | { ok: false; field: 'statement' | 'evidence'; message: string } {
  const trimmed = statement.trim();
  const len = Array.from(trimmed).length;
  if (len < 1 || len > 2000) return { ok: false, field: 'statement', message: '申诉说明需为 1–2000 个字符' };
  const refs = parseEvidenceLines(evidenceText);
  if (!refs.ok) return { ok: false, field: 'evidence', message: refs.message };
  return { ok: true, statement: trimmed, evidenceRefs: refs.items };
}

export interface ReportItemView {
  id: string; status: string; targetTypeLabel: string; targetId: string; reasonLabel: string; detailText: string;
  statusLabel: string; scanLabel: string; scanHint: string; resolutionNote: string; createdAtText: string; handledAtText: string;
}
export function toReportItemView(r: ReportView): ReportItemView {
  return {
    id: r.id, status: r.status, targetTypeLabel: labelTargetType(r.targetType), targetId: r.targetId,
    reasonLabel: labelReasonCode(r.reasonCode), detailText: r.detail.trim() || '未填写补充说明',
    statusLabel: labelReportStatus(r.status), scanLabel: labelScanStatus(r.scanStatus), scanHint: scanStatusHint(r.scanStatus),
    resolutionNote: r.resolutionNote?.trim() || '尚未填写处理结论',
    createdAtText: `${formatShanghaiDate(r.createdAt)} ${formatShanghaiClock(r.createdAt)}`,
    handledAtText: r.handledAt ? `${formatShanghaiDate(r.handledAt)} ${formatShanghaiClock(r.handledAt)}` : '尚未处理',
  };
}

export interface AppealItemView {
  id: string; statusLabel: string; scanLabel: string; scanHint: string; statement: string; evidenceRefs: string[];
  decisionNote: string; resultingStatusLabel: string; createdAtText: string; decidedAtText: string;
  isPending: boolean;
}
export function toAppealItemView(a: AppealView): AppealItemView {
  return {
    id: a.id, statusLabel: labelAppealStatus(a.status), scanLabel: labelScanStatus(a.scanStatus), scanHint: scanStatusHint(a.scanStatus),
    statement: a.statement, evidenceRefs: a.evidenceRefs ?? [],
    decisionNote: a.decisionNote?.trim() || '尚未复核', resultingStatusLabel: labelRestoration(a.resultingStatus),
    createdAtText: `${formatShanghaiDate(a.createdAt)} ${formatShanghaiClock(a.createdAt)}`,
    decidedAtText: a.decidedAt ? `${formatShanghaiDate(a.decidedAt)} ${formatShanghaiClock(a.decidedAt)}` : '尚未复核',
    isPending: a.status === 'SUBMITTED' || a.status === 'UNDER_REVIEW',
  };
}

export interface CaseItemView {
  id: string; caseTypeLabel: string; caseStatusLabel: string; reasonLabel: string; reasonDetail: string; ruleBasis: string;
  evidenceRefs: string[]; createdAtText: string; revokedAtText: string; restorationLabel: string;
  listingTitle: string; listingPriceText: string; listingStatusLabel: string; listingStatus: string;
  latestAppeal: AppealItemView | null; canAppeal: boolean; appealBlockedReason: string;
}
export function toCaseItemView(c: EnforcementCaseView): CaseItemView {
  const appeal = c.latestAppeal ? toAppealItemView(c.latestAppeal) : null;
  const active = c.status === 'ACTIVE';
  const pending = Boolean(appeal?.isPending);
  return {
    id: c.id, caseTypeLabel: labelCaseType(c.caseType), caseStatusLabel: labelCaseStatus(c.status),
    reasonLabel: labelReasonCode(c.reasonCode), reasonDetail: c.reasonDetail, ruleBasis: c.ruleBasis,
    evidenceRefs: c.evidenceRefs ?? [], createdAtText: `${formatShanghaiDate(c.createdAt)} ${formatShanghaiClock(c.createdAt)}`,
    revokedAtText: c.revokedAt ? `${formatShanghaiDate(c.revokedAt)} ${formatShanghaiClock(c.revokedAt)}` : '—',
    restorationLabel: labelRestoration(c.restorationStatus),
    listingTitle: c.listing?.title ?? '书目', listingPriceText: formatPrice(c.listing?.priceCents ?? 0),
    listingStatusLabel: getStatusLabel(c.listing?.status ?? 'REMOVED'), listingStatus: c.listing?.status ?? 'REMOVED',
    latestAppeal: appeal,
    canAppeal: active && !pending,
    appealBlockedReason: !active ? '处置已撤销，无需再次申诉' : pending ? '已有未决申诉，请等待运营人工复核，不会重复创建' : '',
  };
}

const ERROR_MESSAGES: Record<string, string> = {
  REPORT_TARGET_NOT_FOUND: '举报目标不存在或已不可用',
  REPORT_ALREADY_OPEN: '你已举报该目标，请等待处理结果，无需重复提交',
  REPORT_DETAIL_TOO_LONG: '举报说明最多 500 个字符',
  IDEMPOTENCY_KEY_REQUIRED: '举报提交校验标识缺失，请重新提交',
  INVALID_IDEMPOTENCY_KEY: '举报提交校验标识无效，请重新提交',
  IDEMPOTENCY_KEY_CONFLICT: '上次举报提交内容与本次不一致，请先到“我的举报”核对或放弃后重试',
  ENFORCEMENT_CASE_NOT_FOUND: '处置记录不存在或不可访问',
  CASE_NOT_APPEALABLE: '该处置已撤销，不能再提交申诉',
  APPEAL_ALREADY_PENDING: '该处置单已有未决申诉，请等待运营人工复核',
  APPEAL_STATEMENT_INVALID: '申诉说明需为 1–2000 个字符',
  EVIDENCE_REFS_INVALID: '文本引用格式不符合要求：最多 10 条、每条最多 500 字',
};
export function formatGovernanceError(error: unknown, fallback = '操作失败，请稍后重试'): string {
  if (error instanceof ApiError) {
    const specific = ERROR_MESSAGES[error.code];
    if (specific) return error.requestId ? `${specific}（参考编号：${error.requestId}）` : specific;
  }
  return formatApiError(error, fallback);
}

export function formatGovernanceTime(iso: string): string {
  return `${formatShanghaiDate(iso)} ${formatShanghaiClock(iso)}`;
}
