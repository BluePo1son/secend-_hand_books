import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  clearSessionState, currentSessionGuard, guardVerifiedPage, isSessionGuardCurrent, LOGIN_ROUTE, type SessionGuard,
} from '../../state/session';
import {
  formatGovernanceError, toReportItemView, type ReportItemView,
} from '../../utils/governance';

const PAGE_SIZE = 20;
interface Data {
  items: ReportItemView[]; loading: boolean; loadingMore: boolean; error: string; loadMoreError: string;
  nextCursor: string | null; hasMore: boolean; initialized: boolean; empty: boolean; readOnly: boolean;
  total: number; loadToken: number;
}
interface Methods {
  onShow(): Promise<void>; onHide(): void; onUnload(): void; loadPage(reset?: boolean): Promise<void>;
  onRetryTap(): Promise<void>; onReachBottom(): Promise<void>; onLoadMoreRetryTap(): Promise<void>;
  loadMore(): Promise<void>; onPullDownRefresh(): Promise<void>; onGoHomeTap(): void;
  onReportListingTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  handleAuthError(error: unknown, guard: SessionGuard): boolean;
}
interface Runtime { generation: number }
const runtimes = new WeakMap<object, Runtime>();
function runtimeFor(page: object): Runtime {
  let r = runtimes.get(page); if (!r) { r = { generation: 0 }; runtimes.set(page, r); } return r;
}
Page<Data, Methods>({
  data: { items: [], loading: true, loadingMore: false, error: '', loadMoreError: '', nextCursor: null,
    hasMore: false, initialized: false, empty: false, readOnly: false, total: 0, loadToken: 0 },
  async onShow() {
    const runtime = runtimeFor(this); runtime.generation += 1;
    try {
      const user = await guardVerifiedPage();
      if (!user) return;
      this.setData({ readOnly: user.status === 'BANNED' });
      await this.loadPage(true);
    } catch (error) {
      this.setData({ loading: false, initialized: true, empty: false, error: formatGovernanceError(error, '举报进度加载失败，请稍后重试') });
    }
  },
  onHide() { runtimeFor(this).generation += 1; },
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
  async loadPage(reset = true) {
    const runtime = runtimeFor(this); const generation = runtime.generation;
    const guard = currentSessionGuard();
    const requestToken = reset ? this.data.loadToken + 1 : this.data.loadToken;
    if (reset) this.setData({ loadToken: requestToken, items: [], loading: true, loadingMore: false, error: '', loadMoreError: '', nextCursor: null, hasMore: false, initialized: false, empty: false });
    try {
      const page = await api.listMyReports(undefined, PAGE_SIZE);
      if (runtime.generation !== generation || this.data.loadToken !== requestToken || !isSessionGuardCurrent(guard)) return;
      const items = page.items.map(toReportItemView);
      this.setData({ items, nextCursor: page.nextCursor, hasMore: Boolean(page.nextCursor), loading: false, initialized: true, empty: items.length === 0, total: page.total, error: '', loadMoreError: '' });
    } catch (error) {
      if (runtime.generation !== generation || this.data.loadToken !== requestToken) return;
      if (this.handleAuthError(error, guard)) return;
      if (!isSessionGuardCurrent(guard)) return;
      this.setData({ items: [], loading: false, initialized: true, empty: false, nextCursor: null, hasMore: false, error: formatGovernanceError(error, '举报进度加载失败，请稍后重试') });
    }
  },
  async onRetryTap() { this.setData({ error: '' }); await this.loadPage(true); },
  async onReachBottom() { await this.loadMore(); },
  async onLoadMoreRetryTap() { this.setData({ loadMoreError: '' }); await this.loadMore(); },
  async loadMore() {
    const { loading, loadingMore, hasMore, nextCursor, loadMoreError, loadToken } = this.data;
    if (loading || loadingMore || !hasMore || !nextCursor || loadMoreError) return;
    const runtime = runtimeFor(this); const generation = runtime.generation; const guard = currentSessionGuard();
    this.setData({ loadingMore: true, loadMoreError: '' });
    try {
      const page = await api.listMyReports(nextCursor, PAGE_SIZE);
      if (runtime.generation !== generation || this.data.loadToken !== loadToken || !isSessionGuardCurrent(guard)) return;
      const seen = new Set(this.data.items.map((item) => item.id));
      const appended = page.items.map(toReportItemView).filter((item) => !seen.has(item.id));
      this.setData({ items: [...this.data.items, ...appended], nextCursor: page.nextCursor, hasMore: Boolean(page.nextCursor), loadingMore: false, loadMoreError: '', total: page.total });
    } catch (error) {
      if (runtime.generation !== generation || this.data.loadToken !== loadToken) return;
      if (this.handleAuthError(error, guard)) return;
      if (!isSessionGuardCurrent(guard)) return;
      this.setData({ loadingMore: false, loadMoreError: formatGovernanceError(error, '下一页加载失败，请重试') });
    }
  },
  async onPullDownRefresh() {
    try { await this.loadPage(true); } finally { if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh(); }
  },
  onGoHomeTap() { wx.switchTab({ url: '/pages/home/index' }); },
  onReportListingTap(event) {
    const id = event.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(id)}` });
  },
});
