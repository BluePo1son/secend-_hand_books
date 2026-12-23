import type { BookingLocation, BookingSlot } from '../../services/api';
import { ApiError } from '../../services/api-client';
import { api, runtimeStorage } from '../../services/runtime';
import {
  createReservationIntentManager,
  type ReservationIntentManager,
} from '../../services/reservation-idempotency';
import {
  buildDetailReturnTarget,
  clearAuthReturnTarget,
  rememberAuthReturnTarget,
} from '../../state/auth-return';
import {
  clearSessionState,
  currentSessionGuard,
  guardVerifiedPage,
  isSessionGuardCurrent,
  LOGIN_ROUTE,
  sessionState,
  VERIFICATION_ROUTE,
  type SessionGuard,
} from '../../state/session';
import { markBrowseDirty } from '../../state/ui';
import { isUncertainError } from '../../utils/errors';
import { formatPrice, getStatusLabel } from '../../utils/format';
import {
  BOOKING_SAFETY_NOTICE,
  enabledLocations,
  formatReservationError,
  formatReservationSlotRange,
  formatShanghaiClock,
  formatShanghaiDate,
  groupBookingSlots,
  validateReservationForm,
  validateReservationNote,
  type ReservationDateGroup,
  type ReservationSlotOption,
} from '../../utils/reservation';

interface BookingData {
  listingId: string;
  listingTitle: string;
  listingAuthor: string;
  listingPriceText: string;
  listingStatusLabel: string;
  listingAvailable: boolean;
  unavailableNotice: string;
  readOnly: boolean;
  loading: boolean;
  loadError: string;
  ruleText: string;
  dates: ReservationDateGroup[];
  activeDate: string;
  activeSlots: ReservationSlotOption[];
  slotCount: number;
  locations: BookingLocation[];
  selectedSlotStart: string;
  selectedSlotText: string;
  selectedLocationId: string;
  selectedLocationName: string;
  note: string;
  noteLength: number;
  noteError: string;
  fieldError: string;
  feedback: string;
  feedbackKind: 'error' | 'warning' | 'success' | '';
  hasPending: boolean;
  foreignPending: boolean;
  submitting: boolean;
  canSubmit: boolean;
  safetyNotice: string;
}

interface BookingRuntime {
  generation: number;
  identityKey: string;
  manager: ReservationIntentManager | null;
  slots: BookingSlot[];
  locations: BookingLocation[];
}

const runtimes = new WeakMap<object, BookingRuntime>();

function runtimeFor(page: object): BookingRuntime {
  let runtime = runtimes.get(page);
  if (!runtime) {
    runtime = { generation: 0, identityKey: '', manager: null, slots: [], locations: [] };
    runtimes.set(page, runtime);
  }
  return runtime;
}

interface BookingMethods {
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  loadBookingData(afterRejectCode?: string): Promise<void>;
  syncSubmitState(patch?: Partial<BookingData>): void;
  handleAuthError(error: unknown, guard: SessionGuard): boolean;
  onRetryTap(): Promise<void>;
  onDateTap(event: { currentTarget: { dataset: { date?: string } } }): void;
  onSlotTap(event: { currentTarget: { dataset: { start?: string } } }): void;
  onLocationTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onNoteInput(event: { detail: { value: string } }): void;
  onDiscardPendingTap(): void;
  onSubmitTap(): Promise<void>;
  onViewReservationsTap(): void;
  onViewListingTap(): void;
}

Page<BookingData, BookingMethods>({
  data: {
    listingId: '',
    listingTitle: '',
    listingAuthor: '',
    listingPriceText: '',
    listingStatusLabel: '',
    listingAvailable: false,
    unavailableNotice: '',
    readOnly: false,
    loading: true,
    loadError: '',
    ruleText: '',
    dates: [],
    activeDate: '',
    activeSlots: [],
    slotCount: 0,
    locations: [],
    selectedSlotStart: '',
    selectedSlotText: '',
    selectedLocationId: '',
    selectedLocationName: '',
    note: '',
    noteLength: 0,
    noteError: '',
    fieldError: '',
    feedback: '',
    feedbackKind: '',
    hasPending: false,
    foreignPending: false,
    submitting: false,
    canSubmit: false,
    safetyNotice: BOOKING_SAFETY_NOTICE,
  },

  onLoad(options) {
    const listingId = options.id ?? '';
    this.setData({ listingId });
    if (listingId) {
      rememberAuthReturnTarget(buildDetailReturnTarget(listingId));
    }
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
      clearAuthReturnTarget();
      const identityKey = `${user.id}:${api.getToken() ?? ''}`;
      if (runtime.identityKey !== identityKey) {
        runtime.identityKey = identityKey;
        runtime.manager = createReservationIntentManager({
          ownerId: user.id,
          storage: runtimeStorage,
        });
        runtime.slots = [];
        runtime.locations = [];
        this.setData({
          selectedSlotStart: '',
          selectedSlotText: '',
          selectedLocationId: '',
          selectedLocationName: '',
          note: '',
          noteLength: 0,
          noteError: '',
          fieldError: '',
          feedback: '',
          feedbackKind: '',
          hasPending: false,
          foreignPending: false,
          submitting: false,
          dates: [],
          activeDate: '',
          activeSlots: [],
          slotCount: 0,
          locations: [],
        });
      }
      this.setData({ readOnly: user.status === 'BANNED' });
      await this.loadBookingData();
    } catch (error) {
      if (runtime.generation !== generation || !isSessionGuardCurrent(startGuard)) {
        return;
      }
      this.setData({
        loading: false,
        loadError: formatReservationError(error, '预约信息加载失败，请稍后重试'),
      });
    }
  },

  onHide() {
    runtimeFor(this).generation += 1;
    if (this.data.submitting) {
      this.setData({ submitting: false });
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

  async loadBookingData(afterRejectCode) {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    const listingId = this.data.listingId;
    if (!listingId) {
      this.setData({ loading: false, loadError: '缺少书目编号，无法预约' });
      return;
    }
    if (!afterRejectCode) {
      this.setData({ loading: true, loadError: '' });
    }
    try {
      const [listing, config, rawLocations] = await Promise.all([
        api.getListing(listingId),
        api.getBookingConfig(),
        api.listBookingLocations(),
      ]);
      if (
        runtime.generation !== generation ||
        this.data.listingId !== listingId ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const locations = enabledLocations(rawLocations);
      const slots = config.slots;
      runtime.slots = slots;
      runtime.locations = locations;
      const groups = groupBookingSlots(slots);
      const user = sessionState.user;
      const isOwner = Boolean(user && listing.seller.id === user.id);
      let unavailableNotice = '';
      if (user?.status === 'BANNED') {
        unavailableNotice = '账号已被封禁，无法提交预约';
      } else if (isOwner) {
        unavailableNotice = '不能预约自己发布的书目';
      } else if (listing.status !== 'ON_SALE') {
        unavailableNotice = `当前书目为「${getStatusLabel(listing.status)}」，暂不可预约`;
      }
      const listingAvailable = unavailableNotice === '';
      const pending = runtime.manager?.peek() ?? null;
      let hasPending = false;
      let foreignPending = false;
      let selectedSlotStart = this.data.selectedSlotStart;
      let selectedLocationId = this.data.selectedLocationId;
      let note = this.data.note;
      if (pending) {
        if (pending.payload.listingId === listingId) {
          hasPending = true;
          selectedSlotStart = pending.payload.slotStart;
          selectedLocationId = pending.payload.locationId;
          note = pending.payload.note;
        } else {
          foreignPending = true;
          selectedSlotStart = '';
          selectedLocationId = '';
          note = '';
        }
      } else {
        if (!slots.some((slot) => slot.start === selectedSlotStart)) {
          selectedSlotStart = '';
        }
        if (!locations.some((location) => location.id === selectedLocationId)) {
          selectedLocationId = '';
        }
      }
      let activeDate = this.data.activeDate;
      const selectedGroup = groups.find((group) =>
        group.slots.some((slot) => slot.start === selectedSlotStart),
      );
      if (selectedGroup) {
        activeDate = selectedGroup.dateKey;
      } else if (!groups.some((group) => group.dateKey === activeDate)) {
        activeDate = groups[0]?.dateKey ?? '';
      }
      const activeSlots = groups.find((group) => group.dateKey === activeDate)?.slots ?? [];
      const selectedSlot = slots.find((slot) => slot.start === selectedSlotStart);
      const selectedSlotText = selectedSlot
        ? formatReservationSlotRange(selectedSlot.start, selectedSlot.end)
        : selectedSlotStart
          ? `${formatShanghaiDate(selectedSlotStart)} ${formatShanghaiClock(selectedSlotStart)}（保留上次时段）`
          : '';
      const selectedLocation = locations.find((location) => location.id === selectedLocationId);
      const noteCheck = validateReservationNote(note);
      let feedback = this.data.feedback;
      let feedbackKind = this.data.feedbackKind;
      if (hasPending) {
        feedback = '上次预约提交结果尚未确认，已恢复填写内容；请点击“重试提交”沿用同一提交标识。';
        feedbackKind = 'warning';
      } else if (foreignPending) {
        feedback = '你在其他书目有预约提交结果待确认，请先到「我的预约」核对后再预约本书。';
        feedbackKind = 'warning';
      }
      this.setData({
        listingTitle: listing.title,
        listingAuthor: listing.author,
        listingPriceText: formatPrice(listing.priceCents),
        listingStatusLabel: getStatusLabel(listing.status),
        listingAvailable,
        unavailableNotice,
        loading: false,
        loadError: '',
        ruleText: `可选未来 ${config.bookingDays} 天 · 每时段 ${config.slotMinutes} 分钟 · ${config.dayStart}–${config.dayEnd}（${config.timezone}）`,
        dates: groups,
        activeDate,
        activeSlots,
        slotCount: slots.length,
        locations,
        selectedSlotStart,
        selectedSlotText,
        selectedLocationId,
        selectedLocationName: selectedLocation?.name ?? '',
        note,
        noteLength: noteCheck.length,
        noteError: noteCheck.ok ? '' : noteCheck.message,
        feedback,
        feedbackKind,
        hasPending,
        foreignPending,
      });
      this.syncSubmitState();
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
      if (!afterRejectCode) {
        this.setData({
          loading: false,
          loadError: formatReservationError(error, '预约信息加载失败，请稍后重试'),
        });
      }
    }
  },

  syncSubmitState(patch = {}) {
    const merged = { ...this.data, ...patch } as BookingData;
    const runtime = runtimeFor(this);
    let canSubmit = false;
    if (!merged.submitting && !merged.foreignPending) {
      if (merged.hasPending) {
        canSubmit = Boolean(runtime.manager?.peek() && merged.selectedSlotStart && merged.selectedLocationId);
      } else {
        const validation = validateReservationForm({
          slotStart: merged.selectedSlotStart,
          availableSlotStarts: runtime.slots.map((slot) => slot.start),
          locationId: merged.selectedLocationId,
          availableLocationIds: runtime.locations.map((location) => location.id),
          note: merged.note,
        });
        canSubmit = merged.listingAvailable && validation.ok;
      }
    }
    this.setData({ ...patch, canSubmit });
  },

  async onRetryTap() {
    await this.loadBookingData();
  },

  onDateTap(event) {
    if (this.data.hasPending || this.data.foreignPending || this.data.submitting) {
      return;
    }
    const date = event.currentTarget.dataset.date;
    const group = this.data.dates.find((item) => item.dateKey === date);
    if (!group) {
      return;
    }
    const keep = group.slots.find((slot) => slot.start === this.data.selectedSlotStart);
    this.setData({ activeDate: group.dateKey, activeSlots: group.slots, fieldError: '' });
    this.syncSubmitState({
      selectedSlotStart: keep ? keep.start : '',
      selectedSlotText: keep ? formatReservationSlotRange(keep.start, keep.end) : '',
    });
  },

  onSlotTap(event) {
    if (this.data.hasPending || this.data.foreignPending || this.data.submitting) {
      return;
    }
    const start = event.currentTarget.dataset.start;
    const slot = this.data.activeSlots.find((item) => item.start === start);
    if (!slot) {
      return;
    }
    this.setData({ fieldError: '' });
    this.syncSubmitState({
      selectedSlotStart: slot.start,
      selectedSlotText: formatReservationSlotRange(slot.start, slot.end),
    });
  },

  onLocationTap(event) {
    if (this.data.hasPending || this.data.foreignPending || this.data.submitting) {
      return;
    }
    const id = event.currentTarget.dataset.id;
    const location = runtimeFor(this).locations.find((item) => item.id === id);
    if (!location) {
      return;
    }
    this.setData({ fieldError: '' });
    this.syncSubmitState({ selectedLocationId: location.id, selectedLocationName: location.name });
  },

  onNoteInput(event) {
    if (this.data.hasPending || this.data.foreignPending || this.data.submitting) {
      return;
    }
    const note = event.detail.value;
    const check = validateReservationNote(note);
    this.setData({ fieldError: '' });
    this.syncSubmitState({
      note,
      noteLength: check.length,
      noteError: check.ok ? '' : check.message,
    });
  },

  onDiscardPendingTap() {
    if (this.data.submitting) {
      return;
    }
    const runtime = runtimeFor(this);
    runtime.manager?.discard();
    this.setData({
      hasPending: false,
      foreignPending: false,
      feedback: '已放弃这次待确认的预约提交，可修改内容后重新提交。',
      feedbackKind: 'warning',
    });
    this.syncSubmitState({ hasPending: false, foreignPending: false });
  },

  async onSubmitTap() {
    if (this.data.submitting) {
      return;
    }
    const runtime = runtimeFor(this);
    const manager = runtime.manager;
    const generation = runtime.generation;
    const requestGuard = currentSessionGuard();
    if (!manager) {
      this.setData({ feedback: '登录状态已变化，请重新进入预约页。', feedbackKind: 'error' });
      return;
    }
    if (this.data.foreignPending) {
      this.setData({
        feedback: '你在其他书目有预约提交结果待确认，请先到「我的预约」核对。',
        feedbackKind: 'warning',
      });
      return;
    }
    if (this.data.readOnly || !this.data.listingId) {
      this.setData({ feedback: '当前账号或书目状态不可提交预约。', feedbackKind: 'error' });
      return;
    }
    if (!this.data.hasPending) {
      const validation = validateReservationForm({
        slotStart: this.data.selectedSlotStart,
        availableSlotStarts: runtime.slots.map((slot) => slot.start),
        locationId: this.data.selectedLocationId,
        availableLocationIds: runtime.locations.map((location) => location.id),
        note: this.data.note,
      });
      if (!validation.ok) {
        this.setData({
          fieldError: validation.message,
          ...(validation.field === 'note' ? { noteError: validation.message } : {}),
          feedback: validation.message,
          feedbackKind: 'error',
        });
        return;
      }
      if (!this.data.listingAvailable) {
        this.setData({ feedback: this.data.unavailableNotice, feedbackKind: 'error' });
        return;
      }
    }
    const prepared = manager.prepare({
      listingId: this.data.listingId,
      slotStart: this.data.selectedSlotStart,
      locationId: this.data.selectedLocationId,
      note: this.data.note,
    });
    if (prepared.kind === 'mismatch') {
      this.setData({
        feedback: '上次预约提交结果尚未确认，请原样重试或先放弃待确认后再修改。',
        feedbackKind: 'warning',
      });
      return;
    }
    this.syncSubmitState({ submitting: true, feedback: '', feedbackKind: '', fieldError: '' });
    try {
      const result = await api.createReservation(
        prepared.intent.payload.listingId,
        {
          slotStart: prepared.intent.payload.slotStart,
          locationId: prepared.intent.payload.locationId,
          ...(prepared.intent.payload.note ? { note: prepared.intent.payload.note } : {}),
        },
        prepared.intent.key,
      );
      if (
        runtime.generation !== generation ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      manager.settle(prepared.intent.key);
      markBrowseDirty();
      this.setData({
        submitting: false,
        hasPending: false,
        feedback: '预约已提交，等待卖家确认。',
        feedbackKind: 'success',
      });
      wx.navigateTo({
        url: `/pages/reservation-detail/index?id=${encodeURIComponent(result.reservation.id)}`,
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
      this.setData({ submitting: false });
      if (isUncertainError(error)) {
        this.setData({
          hasPending: true,
          feedback: `${formatReservationError(error, '预约提交结果未知')}。填写的预约信息已保留，可点击“重试提交”沿用同一提交标识。`,
          feedbackKind: 'warning',
        });
        this.syncSubmitState({ submitting: false, hasPending: true });
        return;
      }
      manager.settle(prepared.intent.key);
      const message = formatReservationError(error, '预约提交失败，请稍后重试');
      const refreshCodes = [
        'RESERVATION_CONFLICT',
        'LISTING_NOT_AVAILABLE',
        'SLOT_NOT_BOOKABLE',
        'LOCATION_NOT_AVAILABLE',
      ];
      const code = error instanceof ApiError ? error.code : '';
      if (refreshCodes.includes(code)) {
        this.setData({
          hasPending: false,
          feedback: message,
          feedbackKind: 'error',
        });
        await this.loadBookingData(code);
        if (
          runtime.generation !== generation ||
          !isSessionGuardCurrent(requestGuard)
        ) {
          return;
        }
        this.setData({ feedback: message, feedbackKind: 'error' });
        this.syncSubmitState({ hasPending: false });
      } else {
        this.setData({
          hasPending: false,
          feedback: message,
          feedbackKind: 'error',
        });
        this.syncSubmitState({ submitting: false, hasPending: false });
      }
    }
  },

  onViewReservationsTap() {
    wx.navigateTo({ url: '/pages/reservations/index' });
  },

  onViewListingTap() {
    if (this.data.listingId) {
      wx.navigateTo({ url: `/pages/detail/index?id=${encodeURIComponent(this.data.listingId)}` });
    }
  },
});
