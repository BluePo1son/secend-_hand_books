import { ApiError } from '../../services/api-client';
import type { ReservationView } from '../../services/api';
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

type DetailActionKind = 'accept' | 'reject' | 'cancel' | 'complete';

interface ReservationDetailData {
  id: string;
  loading: boolean;
  error: string;
  item: ReservationViewItem | null;
  readOnly: boolean;
  actingAction: DetailActionKind | '';
  feedback: string;
  feedbackKind: 'error' | 'success' | '';
  dialogVisible: boolean;
  dialogAction: DetailActionKind | '';
  dialogTitle: string;
  dialogMessage: string;
  dialogConfirmText: string;
  dialogReason: string;
  dialogReasonError: string;
}

interface ReservationDetailMethods {
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  loadDetail(): Promise<void>;
  onRetryTap(): Promise<void>;
  onActionTap(event: { currentTarget: { dataset: { action?: string } } }): Promise<void>;
  onDialogReasonInput(event: { detail: { value: string } }): void;
  onDialogCancelTap(): void;
  onDialogConfirmTap(): Promise<void>;
  submitAction(action: DetailActionKind, reason: string): Promise<void>;
  closeDialog(): void;
  noop(): void;
  onEnterConversationTap(): void;
  onListingCoverError(): void;
  onOpenListingTap(): void;
  onViewReservationsTap(): void;
  handleAuthError(error: unknown, guard: SessionGuard): boolean;
}

interface DetailRuntime {
  generation: number;
  identityKey: string;
}

const runtimes = new WeakMap<object, DetailRuntime>();

function runtimeFor(page: object): DetailRuntime {
  let runtime = runtimes.get(page);
  if (!runtime) {
    runtime = { generation: 0, identityKey: '' };
    runtimes.set(page, runtime);
  }
  return runtime;
}

function isAction(value: string | undefined): value is DetailActionKind {
  return value === 'accept' || value === 'reject' || value === 'cancel' || value === 'complete';
}

function successMessage(action: DetailActionKind): string {
  switch (action) {
    case 'accept':
      return '已接受预约，当前为待交易，请按约定时间地点当面交易。';
    case 'reject':
      return '已拒绝预约，书目已恢复在售。';
    case 'cancel':
      return '预约已取消，书目状态以服务端记录为准。';
    case 'complete':
      return '已确认完成交易，书目已标记为已售出。';
  }
}

Page<ReservationDetailData, ReservationDetailMethods>({
  data: {
    id: '',
    loading: true,
    error: '',
    item: null,
    readOnly: false,
    actingAction: '',
    feedback: '',
    feedbackKind: '',
    dialogVisible: false,
    dialogAction: '',
    dialogTitle: '',
    dialogMessage: '',
    dialogConfirmText: '',
    dialogReason: '',
    dialogReasonError: '',
  },

  onLoad(options) {
    this.setData({ id: options.id ?? '' });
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
          item: null,
          feedback: '',
          feedbackKind: '',
          actingAction: '',
          dialogVisible: false,
          dialogAction: '',
          dialogReason: '',
          dialogReasonError: '',
        });
      }
      this.setData({ readOnly: user.status === 'BANNED' });
      await this.loadDetail();
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) {
        return;
      }
      this.setData({
        loading: false,
        item: null,
        error: formatReservationError(error, '预约详情加载失败，请稍后重试'),
      });
    }
  },

  onHide() {
    runtimeFor(this).generation += 1;
    if (
      this.data.actingAction ||
      this.data.dialogVisible
    ) {
      // The in-flight response can no longer update this hidden page; onShow reloads authoritative state.
      this.setData({
        actingAction: '',
        dialogVisible: false,
        dialogAction: '',
        dialogReason: '',
        dialogReasonError: '',
      });
    }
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

  async loadDetail() {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    const id = this.data.id;
    if (!id) {
      this.setData({ loading: false, error: '缺少预约编号，无法查看详情', item: null });
      return;
    }
    this.setData({ loading: this.data.item === null, error: '' });
    try {
      const reservation = await api.getReservation(id);
      if (runtime.generation !== generation || !isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({
        loading: false,
        error: '',
        item: toReservationViewItem(reservation),
      });
    } catch (error) {
      if (runtime.generation !== generation) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({
        loading: false,
        item: null,
        error: formatReservationError(error, '预约详情加载失败，请稍后重试'),
      });
    }
  },

  async onRetryTap() {
    this.setData({ loading: true, error: '' });
    await this.loadDetail();
  },

  async onActionTap(event) {
    if (this.data.actingAction) {
      return;
    }
    const action = event.currentTarget.dataset.action;
    const item = this.data.item;
    if (!isAction(action) || !item) {
      return;
    }
    if (this.data.readOnly) {
      this.setData({ feedback: '账号已被封禁，仅可查看预约记录，不能执行操作。', feedbackKind: 'error' });
      return;
    }
    const allowed =
      action === 'accept' ? item.canAccept
      : action === 'reject' ? item.canReject
      : action === 'cancel' ? item.canCancel
      : item.canComplete;
    if (!allowed) {
      this.setData({ feedback: '当前预约状态或角色不允许此操作，请刷新详情。', feedbackKind: 'error' });
      return;
    }
    const needsReason = action === 'reject' || action === 'cancel';
    const titles: Record<DetailActionKind, string> = {
      accept: '接受预约',
      reject: '拒绝预约',
      cancel: item.status === 'PENDING_CONFIRMATION' ? '取消申请' : '取消预约',
      complete: '确认完成交易',
    };
    const contents: Record<DetailActionKind, string> = {
      accept: '接受后预约进入待交易，书目将标记为已预约。请按约定时间地点当面交易，确认接受吗？',
      reject: '拒绝后本次申请结束，书目恢复在售。可填写拒绝原因（0–100 字）。',
      cancel: '取消后预约结束，书目按服务端状态恢复在售。可填写取消原因（0–100 字）。',
      complete: '确认后预约标记为已完成、书目变为已售出，成交数增加且不可再取消或恢复。确认完成吗？',
    };
    if (needsReason) {
      this.setData({
        dialogVisible: true,
        dialogAction: action,
        dialogTitle: titles[action],
        dialogMessage: contents[action],
        dialogConfirmText: action === 'reject' ? '拒绝' : '确认取消',
        dialogReason: '',
        dialogReasonError: '',
      });
      return;
    }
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
    await this.submitAction(action, '');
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
      dialogReason: '',
      dialogReasonError: '',
    });
  },

  onDialogCancelTap() {
    if (this.data.actingAction) {
      return;
    }
    this.closeDialog();
  },

  async onDialogConfirmTap() {
    if (this.data.actingAction || !this.data.dialogAction) {
      return;
    }
    const check = validateReservationReason(this.data.dialogReason);
    if (!check.ok) {
      this.setData({ dialogReasonError: check.message });
      return;
    }
    const action = this.data.dialogAction;
    this.closeDialog();
    await this.submitAction(action, check.reason);
  },

  async submitAction(action, reason) {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    const id = this.data.id;
    this.setData({ actingAction: action, feedback: '', feedbackKind: '' });
    try {
      const updated: ReservationView =
        action === 'accept' ? await api.acceptReservation(id)
        : action === 'complete' ? await api.completeReservation(id)
        : action === 'reject' ? await api.rejectReservation(id, reason)
        : await api.cancelReservation(id, reason);
      if (runtime.generation !== generation || !isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({
        actingAction: '',
        item: toReservationViewItem(updated),
        feedback: successMessage(action),
        feedbackKind: 'success',
      });
    } catch (error) {
      if (runtime.generation !== generation) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      this.setData({ actingAction: '' });
      if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') {
        this.setData({ readOnly: true });
      }
      const message = formatReservationError(error, '预约操作失败，请稍后重试');
      this.setData({ feedback: message, feedbackKind: 'error' });
      if (
        error instanceof ApiError &&
        (error.code === 'INVALID_STATE_TRANSITION' || error.code === 'RESERVATION_NOT_FOUND')
      ) {
        await this.loadDetail();
        if (runtime.generation !== generation || !isSessionGuardCurrent(requestGuard)) {
          return;
        }
        this.setData({ feedback: message, feedbackKind: 'error' });
      }
    }
  },

  onEnterConversationTap() {
    const item = this.data.item;
    if (!item?.canEnterConversation || !item.conversationId) {
      this.setData({ feedback: '当前预约暂无可进入的会话，请稍后刷新。', feedbackKind: 'error' });
      return;
    }
    wx.navigateTo({ url: `/pages/chat/index?id=${encodeURIComponent(item.conversationId)}` });
  },

  onListingCoverError() {
    const item = this.data.item;
    if (
      !item ||
      !item.listingFallbackCover ||
      item.listingCover === item.listingFallbackCover
    ) {
      return;
    }
    this.setData({ item: { ...item, listingCover: item.listingFallbackCover } });
  },

  onOpenListingTap() {
    const item = this.data.item;
    if (!item) {
      return;
    }
    if (!item.canOpenListing) {
      this.setData({ feedback: '该预约关联的书目当前不可查看公开详情，仅保留记录与只读会话。', feedbackKind: 'error' });
      return;
    }
    wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(item.listingId)}` });
  },

  onViewReservationsTap() {
    wx.redirectTo({ url: '/pages/reservations/index' });
  },

  noop() {
    // Prevent background scrolling while the custom reason dialog is visible.
  },
});
