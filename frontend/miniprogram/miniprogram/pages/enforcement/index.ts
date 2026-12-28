import type { EnforcementCaseView } from '../../services/api';
import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  clearSessionState, currentSessionGuard, guardVerifiedPage, isSessionGuardCurrent, LOGIN_ROUTE,
  type SessionGuard,
} from '../../state/session';
import {
  charCount, evidenceFilesNote, formatGovernanceError, parseEvidenceLines, toCaseItemView,
  validateAppealForm, type CaseItemView,
} from '../../utils/governance';

const PAGE_SIZE = 20;
interface Data {
  id: string; listingId: string; banned: boolean; items: CaseItemView[]; item: CaseItemView | null;
  loading: boolean; error: string; loadingMore: boolean; loadMoreError: string; nextCursor: string | null;
  hasMore: boolean; initialized: boolean; empty: boolean; loadToken: number;
  appealStatement: string; statementLength: number; statementError: string; evidenceText: string; evidenceError: string;
  submittingAppeal: boolean; feedback: string; feedbackKind: 'error' | 'warning' | 'success' | ''; evidenceNote: string;
}
interface Runtime { generation: number; autoOpenedListingId: string; currentCase: EnforcementCaseView | null }
const runtimes = new WeakMap<object, Runtime>();
function runtimeFor(page: object): Runtime {
  let r = runtimes.get(page);
  if (!r) { r = { generation: 0, autoOpenedListingId: '', currentCase: null }; runtimes.set(page, r); }
  return r;
}
interface Methods {
  onLoad(options: { id?: string; listingId?: string }): void;
  onShow(): Promise<void>; onHide(): void; onUnload(): void;
  loadList(reset?: boolean): Promise<void>; loadDetail(quiet?: boolean): Promise<void>;
  onRetryTap(): Promise<void>; onReachBottom(): Promise<void>; onLoadMoreRetryTap(): Promise<void>;
  loadMore(): Promise<void>; onPullDownRefresh(): Promise<void>;
  onCardTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onStatementInput(event: { detail: { value: string } }): void;
  onEvidenceInput(event: { detail: { value: string } }): void;
  onSubmitAppeal(): Promise<void>;
  handleAuthError(error: unknown, guard: SessionGuard): boolean;
}
Page<Data, Methods>({
  data: {
    id: '', listingId: '', banned: false, items: [], item: null, loading: true, error: '', loadingMore: false,
    loadMoreError: '', nextCursor: null, hasMore: false, initialized: false, empty: false, loadToken: 0,
    appealStatement: '', statementLength: 0, statementError: '', evidenceText: '', evidenceError: '',
    submittingAppeal: false, feedback: '', feedbackKind: '', evidenceNote: evidenceFilesNote,
  },
  onLoad(options) { this.setData({ id: options.id ?? '', listingId: options.listingId ?? '' }); },
  onHide() { runtimeFor(this).generation += 1; if (this.data.submittingAppeal) this.setData({ submittingAppeal: false }); },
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
    const runtime = runtimeFor(this); runtime.generation += 1;
    const generation = runtime.generation; const startGuard = currentSessionGuard();
    try {
      const user = await guardVerifiedPage();
      if (!user || runtime.generation !== generation) return;
      this.setData({ banned: user.status === 'BANNED', loading: true, error: '', feedback: '', feedbackKind: '' });
      if (this.data.id) await this.loadDetail();
      else await this.loadList(true);
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) return;
      this.setData({ loading: false, error: formatGovernanceError(error, '处置记录加载失败，请稍后重试') });
    }
  },
  async loadList(reset = true) {
    const runtime = runtimeFor(this); const generation = runtime.generation; const guard = currentSessionGuard();
    const requestToken = reset ? this.data.loadToken + 1 : this.data.loadToken;
    if (reset) this.setData({ loadToken: requestToken, items: [], loading: true, loadingMore: false, error: '', loadMoreError: '', nextCursor: null, hasMore: false, initialized: false, empty: false });
    try {
      const isCurrent = () =>
        runtime.generation === generation &&
        this.data.loadToken === requestToken &&
        isSessionGuardCurrent(guard);
      const targetListingId = this.data.listingId;
      const autoLocate = Boolean(targetListingId && runtime.autoOpenedListingId !== targetListingId);
      const firstPage = await api.listMyEnforcementCases(undefined, PAGE_SIZE);
      if (!isCurrent()) return;
      let rawItems = [...firstPage.items];
      let nextCursor = firstPage.nextCursor;
      const visitedCursors = new Set<string>();
      while (autoLocate && !rawItems.some((c) => c.listingId === targetListingId) && nextCursor && !visitedCursors.has(nextCursor)) {
        visitedCursors.add(nextCursor);
        const page = await api.listMyEnforcementCases(nextCursor, PAGE_SIZE);
        if (!isCurrent()) return;
        const seen = new Set(rawItems.map((c) => c.id));
        rawItems = [...rawItems, ...page.items.filter((c) => !seen.has(c.id))];
        nextCursor = page.nextCursor;
      }
      const items = rawItems.map(toCaseItemView);
      this.setData({ items, nextCursor, hasMore: Boolean(nextCursor), loading: false, initialized: true, empty: items.length === 0, error: '', loadMoreError: '' });
      if (autoLocate) {
        const match = rawItems.find((c) => c.listingId === targetListingId);
        if (match) {
          runtime.autoOpenedListingId = targetListingId;
          wx.navigateTo({ url: `/pages/enforcement/index?id=${encodeURIComponent(match.id)}` });
        }
      }
    } catch (error) {
      if (runtime.generation !== generation || this.data.loadToken !== requestToken) return;
      if (this.handleAuthError(error, guard)) return;
      if (!isSessionGuardCurrent(guard)) return;
      this.setData({ items: [], loading: false, initialized: true, empty: false, nextCursor: null, hasMore: false, error: formatGovernanceError(error, '处置记录加载失败，请稍后重试') });
    }
  },
  async loadDetail(quiet = false) {
    const runtime = runtimeFor(this); const generation = runtime.generation; const guard = currentSessionGuard();
    const id = this.data.id;
    if (!quiet) this.setData({ loading: true, error: '' });
    try {
      const raw = await api.getMyEnforcementCase(id);
      if (runtime.generation !== generation || !isSessionGuardCurrent(guard)) return;
      runtime.currentCase = raw;
      const item = toCaseItemView(raw);
      this.setData({ item, loading: false, error: '', appealStatement: item.canAppeal ? this.data.appealStatement : '', statementLength: item.canAppeal ? this.data.statementLength : 0, statementError: '', evidenceText: item.canAppeal ? this.data.evidenceText : '', evidenceError: '' });
    } catch (error) {
      if (runtime.generation !== generation) return;
      if (this.handleAuthError(error, guard)) return;
      if (!isSessionGuardCurrent(guard)) return;
      if (!quiet) this.setData({ item: null, loading: false, error: formatGovernanceError(error, '处置记录加载失败，请稍后重试') });
    }
  },
  async onRetryTap() { if (this.data.id) { this.setData({ loading: true, error: '' }); await this.loadDetail(); } else await this.loadList(true); },
  async onReachBottom() { await this.loadMore(); },
  async onLoadMoreRetryTap() { this.setData({ loadMoreError: '' }); await this.loadMore(); },
  async loadMore() {
    if (this.data.id) return;
    const { loading, loadingMore, hasMore, nextCursor, loadMoreError, loadToken } = this.data;
    if (loading || loadingMore || !hasMore || !nextCursor || loadMoreError) return;
    const runtime = runtimeFor(this); const generation = runtime.generation; const guard = currentSessionGuard();
    this.setData({ loadingMore: true, loadMoreError: '' });
    try {
      const page = await api.listMyEnforcementCases(nextCursor, PAGE_SIZE);
      if (runtime.generation !== generation || this.data.loadToken !== loadToken || !isSessionGuardCurrent(guard)) return;
      const seen = new Set(this.data.items.map((i) => i.id));
      const appended = page.items.map(toCaseItemView).filter((i) => !seen.has(i.id));
      this.setData({ items: [...this.data.items, ...appended], nextCursor: page.nextCursor, hasMore: Boolean(page.nextCursor), loadingMore: false, loadMoreError: '' });
    } catch (error) {
      if (runtime.generation !== generation || this.data.loadToken !== loadToken) return;
      if (this.handleAuthError(error, guard)) return;
      if (!isSessionGuardCurrent(guard)) return;
      this.setData({ loadingMore: false, loadMoreError: formatGovernanceError(error, '下一页加载失败，请重试') });
    }
  },
  async onPullDownRefresh() {
    try { if (this.data.id) await this.loadDetail(); else await this.loadList(true); }
    finally { if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh(); }
  },
  onCardTap(event) {
    const id = event.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: `/pages/enforcement/index?id=${encodeURIComponent(id)}` });
  },
  onStatementInput(event) {
    if (this.data.submittingAppeal) return;
    const appealStatement = event.detail.value; const statementLength = charCount(appealStatement);
    this.setData({ appealStatement, statementLength, statementError: statementLength > 2000 ? '申诉说明最多 2000 个字符' : '', feedback: '', feedbackKind: '' });
  },
  onEvidenceInput(event) {
    if (this.data.submittingAppeal) return;
    const evidenceText = event.detail.value; const parsed = parseEvidenceLines(evidenceText);
    this.setData({ evidenceText, evidenceError: parsed.ok ? '' : parsed.message });
  },
  async onSubmitAppeal() {
    if (this.data.submittingAppeal) return;
    const runtime = runtimeFor(this); const raw = runtime.currentCase; const item = this.data.item;
    if (!raw || !item?.canAppeal) {
      this.setData({ feedback: item?.appealBlockedReason || '当前处置单不可申诉', feedbackKind: 'error' });
      return;
    }
    const validation = validateAppealForm(this.data.appealStatement, this.data.evidenceText);
    if (!validation.ok) {
      this.setData({
        ...(validation.field === 'statement' ? { statementError: validation.message } : { evidenceError: validation.message }),
        feedback: validation.message, feedbackKind: 'error',
      });
      return;
    }
    const generation = runtime.generation; const guard = currentSessionGuard();
    this.setData({ submittingAppeal: true, feedback: '', feedbackKind: '', statementError: '', evidenceError: '' });
    try {
      const appeal = await api.createAppeal(this.data.id, { statement: validation.statement, evidenceRefs: validation.evidenceRefs });
      if (runtime.generation !== generation || !isSessionGuardCurrent(guard)) return;
      const nextCase: EnforcementCaseView = { ...raw, latestAppeal: appeal };
      runtime.currentCase = nextCase;
      this.setData({ submittingAppeal: false, item: toCaseItemView(nextCase), appealStatement: '', statementLength: 0, evidenceText: '', statementError: '', evidenceError: '',
        feedback: `申诉已受理，受理编号：${appeal.id}。内容安全将异步扫描，不影响受理；处置继续生效，等待运营人工复核。`, feedbackKind: 'success' });
    } catch (error) {
      if (runtime.generation !== generation) return;
      if (this.handleAuthError(error, guard)) return;
      if (!isSessionGuardCurrent(guard)) return;
      this.setData({ submittingAppeal: false });
      const message = formatGovernanceError(error, '申诉提交失败，请稍后重试');
      const refreshCodes = ['APPEAL_ALREADY_PENDING', 'CASE_NOT_APPEALABLE', 'ENFORCEMENT_CASE_NOT_FOUND'];
      if (error instanceof ApiError && refreshCodes.includes(error.code)) {
        await this.loadDetail(true);
        if (runtime.generation !== generation || !isSessionGuardCurrent(guard)) return;
      }
      this.setData({ feedback: message, feedbackKind: 'error' });
    }
  },
});
