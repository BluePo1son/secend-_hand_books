import { ApiError } from '../../services/api-client';
import type { ReservationRole } from '../../services/api';
import { api } from '../../services/runtime';
import {
  clearSessionState,
  currentSessionGuard,
  guardVerifiedPage,
  isSessionGuardCurrent,
  LOGIN_ROUTE,
  VERIFICATION_ROUTE,
  type SessionGuard,
} from '../../state/session';
import {
  formatReservationError,
  toReservationViewItem,
  validateReservationReason,
  type ReservationViewItem,
} from '../../utils/reservation';

const PAGE_SIZE = 20;

type ReservationActionKind = 'accept' | 'reject' | 'cancel' | 'complete';

interface ReservationsData {
  role: ReservationRole;
  items: ReservationViewItem[];
  loading: boolean;
  loadingMore: boolean;
  error: string;
  loadMoreError: string;
  nextCursor: string | null;
  hasMore: boolean;
  initialized: boolean;
  empty: boolean;
  readOnly: boolean;
  pendingCount: number;
  loadToken: number;
  actingId: string;
  actingAction: ReservationActionKind | '';
  actionFeedback: string;
  actionFeedbackKind: 'error' | 'success' | '';
  dialogVisible: boolean;
  dialogAction: ReservationActionKind | '';
  dialogReservationId: string;
  dialogTitle: string;
  dialogMessage: string;
  dialogConfirmText: string;
  dialogReason: string;
  dialogReasonError: string;
}

interface ReservationsMethods {
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  loadPage(reset?: boolean): Promise<void>;
  onRoleTap(event: { currentTarget: { dataset: { role?: string } } }): Promise<void>;
  onRetryTap(): Promise<void>;
  onReachBottom(): Promise<void>;
  onLoadMoreRetryTap(): Promise<void>;
  loadMore(): Promise<void>;
  onPullDownRefresh(): Promise<void>;
  onItemTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onListingCoverError(event: { currentTarget: { dataset: { id?: string } } }): void;
  onOpenListingTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onEnterConversationTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onActionTap(event: { currentTarget: { dataset: { id?: string; action?: string } } }): Promise<void>;
  onDialogReasonInput(event: { detail: { value: string } }): void;
  onDialogCancelTap(): void;
  onDialogConfirmTap(): Promise<void>;
  submitAction(action: ReservationActionKind, id: string, reason: string): Promise<void>;
  closeDialog(): void;
  noop(): void;
  handleAuthError(error: unknown, guard: SessionGuard): boolean;
}

interface ReservationsRuntime {
  generation: number;
  identityKey: string;
}

const runtimes = new WeakMap<object, ReservationsRuntime>();

function runtimeFor(page: object): ReservationsRuntime {
  let runtime = runtimes.get(page);
  if (!runtime) {
    runtime = { generation: 0, identityKey: '' };
    runtimes.set(page, runtime);
  }
  return runtime;
}

function isAction(value: string | undefined): value is ReservationActionKind {
  return value === 'accept' || value === 'reject' || value === 'cancel' || value === 'complete';
}

function isRequestLocal(
  page: { data: ReservationsData },
  runtime: ReservationsRuntime,
  generation: number,
  loadToken: number,
  role?: ReservationRole,
): boolean {
  return (
    runtime.generation === generation &&
    page.data.loadToken === loadToken &&
    (role === undefined || page.data.role === role)
  );
}

function actionSuccessMessage(action: ReservationActionKind): string {
  switch (action) {
    case 'accept':
      return '已接受预约，当前为待交易；请按约定时间地点当面交易。';
    case 'reject':
      return '已拒绝预约，书目已恢复在售。';
    case 'cancel':
      return '预约已取消，状态以服务端记录为准。';
    case 'complete':
      return '已确认完成交易，书目已标记为已售出。';
  }
}

Page<ReservationsData, ReservationsMethods>({
  data: {
    role: 'buyer',
    items: [],
    loading: true,
    loadingMore: false,
    error: '',
    loadMoreError: '',
    nextCursor: null,
    hasMore: false,
    initialized: false,
    empty: false,
    readOnly: false,
    pendingCount: 0,
    loadToken: 0,
    actingId: '',
    actingAction: '',
    actionFeedback: '',
    actionFeedbackKind: '',
    dialogVisible: false,
    dialogAction: '',
    dialogReservationId: '',
    dialogTitle: '',
    dialogMessage: '',
    dialogConfirmText: '',
    dialogReason: '',
    dialogReasonError: '',
  },

  async onShow() {
    const runtime = runtimeFor(this);
    runtime.generation += 1;
    const generation = runtime.generation;
    const startGuard = currentSessionGuard();
    try {
      const user = await guardVerifiedPage();
      if (!user || runtime.generation !== generation) {
        return;
      }
      const identityKey = `${user.id}:${api.getToken() ?? ''}`;
      if (runtime.identityKey !== identityKey) {
        runtime.identityKey = identityKey;
        this.setData({
          role: 'buyer',
          items: [],
          pendingCount: 0,
          nextCursor: null,
          hasMore: false,
          initialized: false,
          empty: false,
          actingId: '',
          actingAction: '',
          actionFeedback: '',
          actionFeedbackKind: '',
          dialogVisible: false,
          dialogAction: '',
          dialogReservationId: '',
          dialogReason: '',
          dialogReasonError: '',
        });
      }
      this.setData({ readOnly: user.status === 'BANNED' });
      await this.loadPage(true);
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) {
        return;
      }
      this.setData({
        loading: false,
        initialized: true,
        empty: false,
        error: formatReservationError(error, '预约列表加载失败，请稍后重试'),
      });
    }
  },

  onHide() {
    runtimeFor(this).generation += 1;
    this.setData({
      loading: false,
      loadingMore: false,
      actingId: '',
      actingAction: '',
      dialogVisible: false,
      dialogAction: '',
      dialogReservationId: '',
      dialogReason: '',
      dialogReasonError: '',
    });
  },

  onUnload() {
    runtimeFor(this).generation += 1;
  },

  handleAuthError(error, guard) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        if (!error.tokenInvalidated && !isSessionGuardCurrent(guard)) {
          return false;
        }
        clearSessionState(true);
        wx.reLaunch({ url: LOGIN_ROUTE });
        return true;
      }
      if (error.code === 'VERIFICATION_REQUIRED') {
        if (!isSessionGuardCurrent(guard)) {
          return false;
        }
        clearSessionState(true);
        wx.redirectTo({ url: VERIFICATION_ROUTE });
        return true;
      }
    }
    return false;
  },

  async onRoleTap(event) {
    const next = event.currentTarget.dataset.role;
    if ((next !== 'buyer' && next !== 'seller') || next === this.data.role) {
      return;
    }
    runtimeFor(this).generation += 1;
    this.setData({
      role: next,
      actingId: '',
      actingAction: '',
      actionFeedback: '',
      actionFeedbackKind: '',
      dialogVisible: false,
      dialogAction: '',
      dialogReservationId: '',
      dialogReason: '',
      dialogReasonError: '',
    });
    await this.loadPage(true);
  },

  async loadPage(reset = true) {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    const role = this.data.role;
    const requestToken = reset ? this.data.loadToken + 1 : this.data.loadToken;
    if (reset) {
      this.setData({
        loadToken: requestToken,
        items: [],
        loading: true,
        loadingMore: false,
        error: '',
        loadMoreError: '',
        nextCursor: null,
        hasMore: false,
        initialized: false,
        empty: false,
        pendingCount: 0,
      });
    }
    try {
      const page = await api.listMyReservations(role, undefined, PAGE_SIZE);
      if (
        !isRequestLocal(this, runtime, generation, requestToken, role) ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const items = page.items.map(toReservationViewItem);
      this.setData({
        items,
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        loading: false,
        initialized: true,
        empty: items.length === 0,
        error: '',
        loadMoreError: '',
        pendingCount: role === 'seller' ? page.pendingCount : 0,
      });
    } catch (error) {
      if (!isRequestLocal(this, runtime, generation, requestToken, role)) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({
        items: [],
        loading: false,
        initialized: true,
        empty: false,
        nextCursor: null,
        hasMore: false,
        pendingCount: 0,
        error: formatReservationError(error, '预约列表加载失败，请稍后重试'),
      });
    }
  },

  async onRetryTap() {
    this.setData({ error: '' });
    await this.loadPage(true);
  },

  async onReachBottom() {
    await this.loadMore();
  },

  async onLoadMoreRetryTap() {
    this.setData({ loadMoreError: '' });
    await this.loadMore();
  },

  async loadMore() {
    const { loading, loadingMore, hasMore, nextCursor, loadMoreError, loadToken, role } = this.data;
    if (loading || loadingMore || !hasMore || !nextCursor || loadMoreError) {
      return;
    }
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    this.setData({ loadingMore: true, loadMoreError: '' });
    try {
      const page = await api.listMyReservations(role, nextCursor, PAGE_SIZE);
      if (
        !isRequestLocal(this, runtime, generation, loadToken, role) ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const seen = new Set(this.data.items.map((item) => item.id));
      const appended: ReservationViewItem[] = [];
      for (const reservation of page.items) {
        if (!seen.has(reservation.id)) {
          seen.add(reservation.id);
          appended.push(toReservationViewItem(reservation));
        }
      }
      this.setData({
        items: [...this.data.items, ...appended],
        nextCursor: page.nextCursor,
        hasMore: Boolean(page.nextCursor),
        loadingMore: false,
        loadMoreError: '',
        pendingCount: role === 'seller' ? page.pendingCount : 0,
      });
    } catch (error) {
      if (!isRequestLocal(this, runtime, generation, loadToken, role)) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({
        loadingMore: false,
        loadMoreError: formatReservationError(error, '下一页加载失败，请重试'),
      });
    }
  },

  async onPullDownRefresh() {
    try {
      // A refresh must not invalidate the acting token while a state-changing POST is still in flight.
      if (this.data.actingId || this.data.actingAction) {
        return;
      }
      if (this.data.initialized) {
        await this.loadPage(true);
      } else {
        await this.onShow();
      }
    } finally {
      if (typeof wx.stopPullDownRefresh === 'function') {
        wx.stopPullDownRefresh();
      }
    }
  },

  onItemTap(event) {
    const id = event.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({ url: `/pages/reservation-detail/index?id=${encodeURIComponent(id)}` });
    }
  },

  onListingCoverError(event) {
    const id = event.currentTarget.dataset.id;
    const item = this.data.items.find((candidate) => candidate.id === id);
    if (
      !item ||
      !item.listingFallbackCover ||
      item.listingCover === item.listingFallbackCover
    ) {
      return;
    }
    this.setData({
      items: this.data.items.map((candidate) =>
        candidate.id === id
          ? { ...candidate, listingCover: candidate.listingFallbackCover }
          : candidate,
      ),
    });
  },

  onOpenListingTap(event) {
    const id = event.currentTarget.dataset.id;
    const item = this.data.items.find((candidate) => candidate.id === id);
    if (!item) {
      return;
    }
    if (!item.canOpenListing) {
      this.setData({
        actionFeedback: '该预约关联的书目当前不可查看公开详情，仅保留预约记录与只读会话。',
        actionFeedbackKind: 'error',
      });
      return;
    }
    wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(item.listingId)}` });
  },

  onEnterConversationTap(event) {
    const id = event.currentTarget.dataset.id;
    const item = this.data.items.find((candidate) => candidate.id === id);
    if (!item) {
      return;
    }
    if (!item.canEnterConversation || !item.conversationId) {
      this.setData({
        actionFeedback: '当前预约暂无可进入的会话，请稍后刷新记录。',
        actionFeedbackKind: 'error',
      });
      return;
    }
    wx.navigateTo({ url: `/pages/chat/index?id=${encodeURIComponent(item.conversationId)}` });
  },

  async onActionTap(event) {
    if (this.data.actingId) {
      return;
    }
    const id = event.currentTarget.dataset.id;
    const action = event.currentTarget.dataset.action;
    if (!id || !isAction(action)) {
      return;
    }
    const item = this.data.items.find((candidate) => candidate.id === id);
    if (!item) {
      return;
    }
    if (this.data.readOnly) {
      this.setData({ actionFeedback: '账号已被封禁，仅可查看预约记录，不能执行操作。', actionFeedbackKind: 'error' });
      return;
    }
    const allowed =
      action === 'accept' ? item.canAccept
      : action === 'reject' ? item.canReject
      : action === 'cancel' ? item.canCancel
      : item.canComplete;
    if (!allowed) {
      this.setData({ actionFeedback: '当前预约状态或角色不允许此操作，请刷新记录。', actionFeedbackKind: 'error' });
      return;
    }
    const needsReason = action === 'reject' || action === 'cancel';
    const titles: Record<ReservationActionKind, string> = {
      accept: '接受预约',
      reject: '拒绝预约',
      cancel: item.status === 'PENDING_CONFIRMATION' ? '取消申请' : '取消预约',
      complete: '确认完成交易',
    };
    const contents: Record<ReservationActionKind, string> = {
      accept: '接受后预约进入待交易，书目将标记为已预约。请按约定时间地点当面交易，确认接受吗？',
      reject: '拒绝后本次申请结束，书目恢复在售。可填写拒绝原因（0–100 字）。',
      cancel: '取消后预约结束，书目按服务端状态恢复在售。可填写取消原因（0–100 字）。',
      complete: '确认后预约标记为已完成、书目变为已售出，成交数增加且不可再取消或恢复。确认完成吗？',
    };
    if (needsReason) {
      this.setData({
        dialogVisible: true,
        dialogAction: action,
        dialogReservationId: id,
        dialogTitle: titles[action],
        dialogMessage: contents[action],
        dialogConfirmText: action === 'reject' ? '拒绝' : '确认取消',
        dialogReason: '',
        dialogReasonError: '',
      });
      return;
    }
    // Non-editable native confirmation renders regular wrapped content; only the editable
    // native modal is replaced by the in-page dialog above.
    const confirmed = await new Promise<{ confirm: boolean }>((resolve) => {
      wx.showModal({
        title: titles[action],
        content: contents[action],
        confirmText: action === 'complete' ? '确认完成' : '接受',
        cancelText: '再想想',
        success: (result) => resolve({ confirm: Boolean(result.confirm) }),
        fail: () => resolve({ confirm: false }),
      });
    });
    if (!confirmed.confirm) {
      return;
    }
    await this.submitAction(action, id, '');
  },

  onDialogReasonInput(event) {
    const value = event.detail.value ?? '';
    const check = validateReservationReason(value);
    this.setData({
      dialogReason: value,
      dialogReasonError: check.ok ? '' : check.message,
    });
  },

  closeDialog() {
    this.setData({
      dialogVisible: false,
      dialogAction: '',
      dialogReservationId: '',
      dialogReason: '',
      dialogReasonError: '',
    });
  },

  onDialogCancelTap() {
    if (this.data.actingId) {
      return;
    }
    this.closeDialog();
  },

  async onDialogConfirmTap() {
    if (this.data.actingId || !this.data.dialogAction || !this.data.dialogReservationId) {
      return;
    }
    const check = validateReservationReason(this.data.dialogReason);
    if (!check.ok) {
      this.setData({ dialogReasonError: check.message });
      return;
    }
    const action = this.data.dialogAction;
    const id = this.data.dialogReservationId;
    this.closeDialog();
    await this.submitAction(action, id, check.reason);
  },

  async submitAction(action, id, reason) {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    const role = this.data.role;
    const loadToken = this.data.loadToken;
    this.setData({ actingId: id, actingAction: action, actionFeedback: '', actionFeedbackKind: '' });
    try {
      const updated =
        action === 'accept' ? await api.acceptReservation(id)
        : action === 'complete' ? await api.completeReservation(id)
        : action === 'reject' ? await api.rejectReservation(id, reason)
        : await api.cancelReservation(id, reason);
      if (
        !isRequestLocal(this, runtime, generation, loadToken, role) ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const replacement = toReservationViewItem(updated);
      const items = this.data.items.map((item) => (item.id === id ? replacement : item));
      this.setData({ items, actingId: '', actingAction: '' });
      await this.loadPage(true);
      if (
        runtime.generation !== generation ||
        this.data.role !== role ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      this.setData({
        actionFeedback: actionSuccessMessage(action),
        actionFeedbackKind: 'success',
      });
    } catch (error) {
      if (!isRequestLocal(this, runtime, generation, loadToken, role)) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({ actingId: '', actingAction: '' });
      if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') {
        this.setData({ readOnly: true });
      }
      const message = formatReservationError(error, '预约操作失败，请稍后重试');
      this.setData({ actionFeedback: message, actionFeedbackKind: 'error' });
      if (
        error instanceof ApiError &&
        (error.code === 'INVALID_STATE_TRANSITION' || error.code === 'RESERVATION_NOT_FOUND')
      ) {
        await this.loadPage(true);
        if (
          runtime.generation !== generation ||
          this.data.role !== role ||
          !isSessionGuardCurrent(requestGuard)
        ) {
          return;
        }
        this.setData({ actionFeedback: message, actionFeedbackKind: 'error' });
      }
    }
  },

  noop() {
    // Prevent background scrolling while the custom reason dialog is visible.
  },
});
