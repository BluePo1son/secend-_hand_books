import { ApiError } from '../../services/api-client';
import { api, runtimeStorage } from '../../services/runtime';
import {
  createReportIntentManager,
  type ReportIntentManager,
} from '../../services/report-idempotency';
import {
  clearSessionState,
  currentSessionGuard,
  guardVerifiedPage,
  isSessionGuardCurrent,
  LOGIN_ROUTE,
  type SessionGuard,
} from '../../state/session';
import { isUncertainError } from '../../utils/errors';
import {
  REASON_OPTIONS,
  charCount,
  formatGovernanceError,
  labelTargetType,
  validateReportForm,
} from '../../utils/governance';

interface ReportData {
  targetType: string;
  targetId: string;
  targetLabel: string;
  reasons: typeof REASON_OPTIONS;
  reasonCode: string;
  detail: string;
  detailLength: number;
  detailError: string;
  loading: boolean;
  readOnly: boolean;
  submitting: boolean;
  hasPending: boolean;
  foreignPending: boolean;
  canSubmit: boolean;
  feedback: string;
  feedbackKind: 'error' | 'warning' | 'success' | '';
  submittedId: string;
  fieldError: string;
  pendingTargetLabel: string;
}
interface ReportRuntime {
  generation: number;
  identityKey: string;
  manager: ReportIntentManager | null;
}
const runtimes = new WeakMap<object, ReportRuntime>();
function runtimeFor(page: object): ReportRuntime {
  let r = runtimes.get(page);
  if (!r) { r = { generation: 0, identityKey: '', manager: null }; runtimes.set(page, r); }
  return r;
}
interface ReportMethods {
  onLoad(options: { targetType?: string; targetId?: string }): void;
  onShow(): Promise<void>; onHide(): void; onUnload(): void;
  syncSubmitState(patch?: Partial<ReportData>): void;
  onReasonTap(event: { currentTarget: { dataset: { code?: string } } }): void;
  onDetailInput(event: { detail: { value: string } }): void;
  onDiscardPendingTap(): void;
  onRetryPendingTap(): void;
  onSubmitTap(): Promise<void>;
  onViewProgressTap(): void;
  handleAuthError(error: unknown, guard: SessionGuard): boolean;
}
Page<ReportData, ReportMethods>({
  data: {
    targetType: '', targetId: '', targetLabel: '', reasons: REASON_OPTIONS, reasonCode: '', detail: '',
    detailLength: 0, detailError: '', loading: true, readOnly: false, submitting: false,
    hasPending: false, foreignPending: false, canSubmit: false, feedback: '', feedbackKind: '',
    submittedId: '', fieldError: '', pendingTargetLabel: '',
  },
  onLoad(options) {
    const targetType = options.targetType ?? '';
    const targetId = options.targetId ?? '';
    this.setData({ targetType, targetId, targetLabel: `${labelTargetType(targetType)}（${targetId || '缺少目标编号'}）` });
  },
  onHide() {
    runtimeFor(this).generation += 1;
    if (this.data.submitting) this.setData({ submitting: false });
  },
  onUnload() { runtimeFor(this).generation += 1; },
  handleAuthError(error, guard) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        if (!error.tokenInvalidated && !isSessionGuardCurrent(guard)) return false;
        clearSessionState(true); wx.reLaunch({ url: LOGIN_ROUTE }); return true;
      }
      if (error.code === 'VERIFICATION_REQUIRED') {
        if (!isSessionGuardCurrent(guard)) return false;
        clearSessionState(true); wx.redirectTo({ url: '/pages/verification/index' }); return true;
      }
    }
    return false;
  },
  async onShow() {
    const runtime = runtimeFor(this);
    runtime.generation += 1;
    const generation = runtime.generation;
    const startGuard = currentSessionGuard();
    try {
      const user = await guardVerifiedPage();
      if (!user || runtime.generation !== generation) return;
      const identityKey = `${user.id}:${api.getToken() ?? ''}`;
      if (runtime.identityKey !== identityKey) {
        runtime.identityKey = identityKey;
        runtime.manager = createReportIntentManager({ ownerId: user.id, storage: runtimeStorage });
        this.setData({ reasonCode: '', detail: '', detailLength: 0, detailError: '', feedback: '', feedbackKind: '', submittedId: '', hasPending: false, foreignPending: false, submitting: false, pendingTargetLabel: '' });
      }
      const pending = runtime.manager?.peek() ?? null;
      let hasPending = false; let foreignPending = false; let reasonCode = this.data.reasonCode; let detail = this.data.detail;
      let feedback = this.data.feedback; let feedbackKind = this.data.feedbackKind;
      let pendingTargetLabel = '';
      if (pending) {
        pendingTargetLabel = `${labelTargetType(pending.payload.targetType)}（${pending.payload.targetId}）`;
        if (pending.payload.targetType === this.data.targetType && pending.payload.targetId === this.data.targetId) {
          hasPending = true; reasonCode = pending.payload.reasonCode; detail = pending.payload.detail;
          feedback = '上次举报提交结果尚未确认，已恢复填写内容；请重试沿用同一提交标识，避免重复受理。';
          feedbackKind = 'warning';
        } else {
          foreignPending = true;
          feedback = `你在另一举报目标 ${pendingTargetLabel} 有提交结果待确认；可直接去原目标重试，或放弃后重新举报当前目标。`;
          feedbackKind = 'warning';
        }
      }
      this.setData({ loading: false, readOnly: user.status === 'BANNED', hasPending, foreignPending, reasonCode, detail, pendingTargetLabel,
        detailLength: charCount(detail), feedback, feedbackKind });
      this.syncSubmitState();
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) return;
      this.setData({ loading: false, feedback: formatGovernanceError(error, '举报页面加载失败，请稍后重试'), feedbackKind: 'error' });
    }
  },
  syncSubmitState(patch = {}) {
    const merged = { ...this.data, ...patch } as ReportData;
    const valid = validateReportForm(merged).ok;
    this.setData({ ...patch, canSubmit: !merged.submitting && !merged.readOnly && !merged.foreignPending && !merged.submittedId && valid });
  },
  onReasonTap(event) {
    if (this.data.hasPending || this.data.foreignPending || this.data.submitting || this.data.submittedId) return;
    const code = event.currentTarget.dataset.code ?? '';
    if (!REASON_OPTIONS.some((o) => o.value === code)) return;
    this.setData({ fieldError: '' });
    this.syncSubmitState({ reasonCode: code });
  },
  onDetailInput(event) {
    if (this.data.hasPending || this.data.foreignPending || this.data.submitting || this.data.submittedId) return;
    const detail = event.detail.value;
    const length = charCount(detail);
    this.setData({ fieldError: '' });
    this.syncSubmitState({ detail, detailLength: length, detailError: length > 500 ? '举报说明最多 500 个字符' : '' });
  },
  onDiscardPendingTap() {
    if (this.data.submitting) return;
    runtimeFor(this).manager?.discard();
    this.setData({ hasPending: false, foreignPending: false, pendingTargetLabel: '', feedback: '已放弃本次待确认举报，可修改后重新提交。', feedbackKind: 'warning' });
    this.syncSubmitState({ hasPending: false, foreignPending: false, pendingTargetLabel: '' });
  },
  onRetryPendingTap() {
    if (this.data.submitting) return;
    const pending = runtimeFor(this).manager?.peek();
    if (!pending) return;
    wx.redirectTo({ url: `/pages/report/index?targetType=${encodeURIComponent(pending.payload.targetType)}&targetId=${encodeURIComponent(pending.payload.targetId)}` });
  },
  async onSubmitTap() {
    if (this.data.submitting || this.data.submittedId) return;
    const runtime = runtimeFor(this);
    const manager = runtime.manager;
    if (!manager) return;
    if (this.data.readOnly) {
      this.setData({ feedback: '账号已被封禁，不能提交新举报；仍可查看本人举报进度与处置申诉。', feedbackKind: 'error' });
      return;
    }
    if (this.data.foreignPending) {
      this.setData({ feedback: '请先处理另一举报目标的待确认提交。', feedbackKind: 'warning' });
      return;
    }
    if (!this.data.hasPending) {
      const validation = validateReportForm(this.data);
      if (!validation.ok) {
        this.setData({ fieldError: validation.message, feedback: validation.message, feedbackKind: 'error' });
        return;
      }
    }
    const prepared = manager.prepare({ targetType: this.data.targetType as never, targetId: this.data.targetId, reasonCode: this.data.reasonCode as never, detail: this.data.detail });
    if (prepared.kind === 'mismatch') {
      this.setData({ feedback: '上次举报提交结果尚未确认，请原样重试或先放弃待确认再修改。', feedbackKind: 'warning' });
      return;
    }
    const generation = runtime.generation;
    const guard = currentSessionGuard();
    this.syncSubmitState({ submitting: true, feedback: '', feedbackKind: '', fieldError: '' });
    try {
      const report = await api.createReport(prepared.intent.payload, prepared.intent.key);
      if (runtime.generation !== generation || !isSessionGuardCurrent(guard)) return;
      manager.settle(prepared.intent.key);
      this.setData({ submitting: false, hasPending: false, submittedId: report.id,
        feedback: `举报已受理，受理编号：${report.id}。内容安全将异步扫描，不会延迟受理，也不会自动处罚被举报方。`, feedbackKind: 'success' });
      this.syncSubmitState({ submitting: false, hasPending: false });
    } catch (error) {
      if (runtime.generation !== generation) return;
      if (this.handleAuthError(error, guard)) return;
      if (!isSessionGuardCurrent(guard)) return;
      this.setData({ submitting: false });
      if (isUncertainError(error)) {
        this.setData({ hasPending: true, feedback: `${formatGovernanceError(error, '举报提交结果未知')}。填写的举报信息已保留，请点击“重试提交”沿用同一提交标识。`, feedbackKind: 'warning' });
        this.syncSubmitState({ submitting: false, hasPending: true });
        return;
      }
      manager.settle(prepared.intent.key);
      if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') this.setData({ readOnly: true });
      this.setData({ hasPending: false, feedback: formatGovernanceError(error, '举报提交失败，请稍后重试'), feedbackKind: 'error' });
      this.syncSubmitState({ submitting: false, hasPending: false });
    }
  },
  onViewProgressTap() {
    wx.navigateTo({ url: '/pages/my-reports/index' });
  },
});
