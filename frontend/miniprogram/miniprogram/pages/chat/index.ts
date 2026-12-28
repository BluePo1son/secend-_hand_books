import type {
  ConversationEntryView,
  ConversationView,
} from '../../services/api';
import { ApiError } from '../../services/api-client';
import { api } from '../../services/runtime';
import {
  getRememberedConversation,
  rememberConversation,
} from '../../state/conversation-cache';
import { refreshMessagesTabBadge } from '../../state/message-badge';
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
  canSendForConversation,
  getSendBlockNotice,
  toChatEntryView,
  toConversationHeaderView,
  type ChatEntryView,
  type ConversationHeaderView,
} from '../../utils/chat';
import { formatApiError } from '../../utils/errors';
import { getAvatarAsset } from '../../utils/format';
import { invalidateMessagesBadgeUpdates } from '../../utils/tab-badge';
import {
  compareDecimalIds,
  countUnicodeChars,
  createMessageSendManager,
  isRetryableMessageError,
  maxDecimalId,
  validateMessageDraft,
  type MessageSendManager,
} from '../../utils/message';

const POLL_INTERVAL_MS = 4000;
const MAX_BACKOFF_MS = 30000;
const LATEST_BOTTOM_THRESHOLD_PX = 48;

interface ChatData {
  conversationId: string;
  conversation: ConversationHeaderView | null;
  entries: ChatEntryView[];
  loading: boolean;
  loadError: string;
  pollError: string;
  readError: string;
  initialized: boolean;
  readOnly: boolean;
  sendAllowed: boolean;
  sendBlockedNotice: string;
  draft: string;
  messageLength: number;
  canSend: boolean;
  sending: boolean;
  hasPendingSend: boolean;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
  lastEntryId: string | null;
  currentUserId: string;
  scrollIntoView: string;
}

interface ChatRuntime {
  manager: MessageSendManager;
  active: boolean;
  generation: number;
  pollingGeneration: number | null;
  initializingGeneration: number | null;
  initialized: boolean;
  pollTimer: ReturnType<typeof setTimeout> | null;
  failureCount: number;
  lastReportedReadId: string | null;
  readingGeneration: number | null;
  identityKey: string;
  currentUserAvatar: string;
  counterpartAvatar: string;
  followingLatest: boolean;
}

const runtimes = new WeakMap<object, ChatRuntime>();

function runtimeFor(page: object): ChatRuntime {
  let runtime = runtimes.get(page);
  if (!runtime) {
    runtime = {
      manager: createMessageSendManager(),
      active: false,
      generation: 0,
      pollingGeneration: null,
      initializingGeneration: null,
      initialized: false,
      pollTimer: null,
      failureCount: 0,
      lastReportedReadId: null,
      readingGeneration: null,
      identityKey: '',
      currentUserAvatar: getAvatarAsset('avatar_default'),
      counterpartAvatar: getAvatarAsset('avatar_default'),
      followingLatest: true,
    };
    runtimes.set(page, runtime);
  }
  return runtime;
}

function isLocalChatCurrent(
  page: { data: ChatData },
  runtime: ChatRuntime,
  generation: number,
  conversationId: string,
): boolean {
  return (
    runtime.active &&
    runtime.generation === generation &&
    page.data.conversationId === conversationId
  );
}

interface ChatMethods {
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  clearPollTimer(): void;
  scheduleNextPoll(delay: number): void;
  refreshComposer(patch?: Partial<ChatData>): void;
  applyConversation(conversation: ConversationView): void;
  applyEntries(items: ConversationEntryView[]): void;
  loadInitialEntries(): Promise<void>;
  pollEntries(): Promise<void>;
  reportReadIfNeeded(): Promise<void>;
  handleAuthError(error: unknown, sessionGuard: SessionGuard): boolean;
  onRetryLoadTap(): Promise<void>;
  onRetryPollTap(): Promise<void>;
  onRetryReadTap(): Promise<void>;
  onDraftInput(event: { detail: { value: string } }): void;
  onSendTap(): Promise<void>;
  onListingTap(): void;
  onListingCoverError(): void;
  onReportUserTap(): void;
  onReportMessageTap(event: { currentTarget: { dataset: { id?: string } } }): void;
  onMessageScroll(event: {
    detail: { scrollTop?: number; scrollHeight?: number; clientHeight?: number };
  }): void;
}

Page<ChatData, ChatMethods>({
  data: {
    conversationId: '',
    conversation: null,
    entries: [],
    loading: true,
    loadError: '',
    pollError: '',
    readError: '',
    initialized: false,
    readOnly: false,
    sendAllowed: false,
    sendBlockedNotice: '',
    draft: '',
    messageLength: 0,
    canSend: false,
    sending: false,
    hasPendingSend: false,
    feedback: '',
    feedbackKind: '',
    lastEntryId: null,
    currentUserId: '',
    scrollIntoView: '',
  },

  onLoad(options) {
    this.setData({ conversationId: options.id ?? '' });
  },

  async onShow() {
    const runtime = runtimeFor(this);
    runtime.active = true;
    runtime.generation += 1;
    const generation = runtime.generation;
    this.clearPollTimer();
    const startGuard = currentSessionGuard();
    try {
      const user = await guardVerifiedPage();
      if (!user || !runtime.active || runtime.generation !== generation) {
        return;
      }
      const identityKey = `${user.id}:${api.getToken() ?? ''}`;
      if (runtime.identityKey !== identityKey) {
        runtime.identityKey = identityKey;
        runtime.initialized = false;
        runtime.initializingGeneration = null;
        runtime.pollingGeneration = null;
        runtime.readingGeneration = null;
        runtime.failureCount = 0;
        runtime.lastReportedReadId = null;
        runtime.manager = createMessageSendManager();
        runtime.followingLatest = true;
        this.setData({
          entries: [],
          conversation: null,
          lastEntryId: null,
          initialized: false,
          draft: '',
          messageLength: 0,
          canSend: false,
          sending: false,
          hasPendingSend: false,
          feedback: '',
          feedbackKind: '',
          loadError: '',
          pollError: '',
          readError: '',
          scrollIntoView: '',
        });
      } else if (this.data.sending) {
        // An older-generation send response will be ignored; allow an idempotent retry.
        this.refreshComposer({ sending: false });
      }
      const readOnly = user.status === 'BANNED';
      runtime.currentUserAvatar = getAvatarAsset(user.avatarKey);
      this.setData({ currentUserId: user.id, readOnly, loadError: '' });
      if (!this.data.conversationId) {
        runtime.active = false;
        this.setData({ loading: false, loadError: '缺少会话编号，无法查看消息' });
        return;
      }
      const cached = getRememberedConversation(user.id, this.data.conversationId);
      if (cached) {
        this.applyConversation(cached);
      }
      if (!runtime.initialized) {
        await this.loadInitialEntries();
      } else {
        await this.pollEntries();
      }
    } catch (error) {
      if (!runtime.active || runtime.generation !== generation) {
        return;
      }
      if (!isSessionGuardCurrent(startGuard)) {
        return;
      }
      runtime.active = false;
      this.setData({
        loading: false,
        loadError: formatApiError(error, '会话加载失败，请稍后重试'),
      });
    }
  },

  onHide() {
    const runtime = runtimeFor(this);
    runtime.active = false;
    runtime.generation += 1;
    this.clearPollTimer();
    invalidateMessagesBadgeUpdates();
    if (this.data.sending) {
      this.refreshComposer({ sending: false });
    }
  },

  onUnload() {
    const runtime = runtimeFor(this);
    runtime.active = false;
    runtime.generation += 1;
    this.clearPollTimer();
    invalidateMessagesBadgeUpdates();
  },

  clearPollTimer() {
    const runtime = runtimeFor(this);
    if (runtime.pollTimer !== null) {
      clearTimeout(runtime.pollTimer);
      runtime.pollTimer = null;
    }
  },

  scheduleNextPoll(delay) {
    const runtime = runtimeFor(this);
    if (!runtime.active) {
      return;
    }
    const generation = runtime.generation;
    this.clearPollTimer();
    runtime.pollTimer = setTimeout(() => {
      runtime.pollTimer = null;
      if (runtime.active && runtime.generation === generation) {
        void this.pollEntries();
      }
    }, delay);
  },

  refreshComposer(patch = {}) {
    const draft = patch.draft !== undefined ? patch.draft : this.data.draft;
    const sending = patch.sending !== undefined ? patch.sending : this.data.sending;
    const sendAllowed = patch.sendAllowed !== undefined ? patch.sendAllowed : this.data.sendAllowed;
    const pending = runtimeFor(this).manager.peek();
    const mismatch = Boolean(pending && pending.body !== draft.trim());
    const canSend = Boolean(
      sendAllowed && !sending && !mismatch && validateMessageDraft(draft).ok,
    );
    this.setData({
      ...patch,
      draft,
      messageLength: countUnicodeChars(draft.trim()),
      hasPendingSend: Boolean(pending),
      canSend,
    });
  },

  applyConversation(conversation) {
    const runtime = runtimeFor(this);
    runtime.counterpartAvatar = getAvatarAsset(conversation.counterpart.avatarKey);
    const readOnly = this.data.readOnly;
    const sendAllowed = canSendForConversation(conversation, readOnly);
    const notice = getSendBlockNotice(conversation.listing.status, readOnly);
    const header = toConversationHeaderView(conversation);
    rememberConversation(this.data.currentUserId, conversation);
    this.refreshComposer({
      conversation: header,
      sendAllowed,
      sendBlockedNotice: notice,
    });
  },

  applyEntries(items) {
    if (items.length === 0) {
      return;
    }
    const runtime = runtimeFor(this);
    const currentUserId = this.data.currentUserId;
    const seen = new Set(this.data.entries.map((entry) => entry.id));
    const added: ChatEntryView[] = [];
    let acknowledgedBody: string | null = null;
    for (const raw of items) {
      if (!seen.has(raw.id)) {
        seen.add(raw.id);
        added.push(
          toChatEntryView(raw, currentUserId, {
            currentUserAvatar: runtime.currentUserAvatar,
            counterpartAvatar: runtime.counterpartAvatar,
          }),
        );
      }
      if (
        raw.clientMessageId &&
        raw.actorUserId === currentUserId &&
        runtime.manager.peek()?.clientMessageId === raw.clientMessageId
      ) {
        const pending = runtime.manager.peek();
        runtime.manager.acknowledge(raw.clientMessageId);
        acknowledgedBody = pending?.body ?? null;
      }
    }
    const entries =
      added.length > 0
        ? [...this.data.entries, ...added].sort((left, right) =>
            compareDecimalIds(left.id, right.id),
          )
        : this.data.entries;
    const lastEntryId = maxDecimalId(
      this.data.lastEntryId,
      items.map((entry) => entry.id),
    );
    const draft =
      acknowledgedBody !== null && this.data.draft.trim() === acknowledgedBody
        ? ''
        : this.data.draft;
    const shouldFollowLatest = added.length > 0 && runtime.followingLatest && lastEntryId !== null;
    this.refreshComposer({
      entries,
      lastEntryId,
      ...(draft !== this.data.draft ? { draft } : {}),
      ...(shouldFollowLatest ? { scrollIntoView: `msg-${lastEntryId}` } : {}),
      ...(acknowledgedBody !== null ? { feedback: '', feedbackKind: '' as const } : {}),
    });
  },

  async loadInitialEntries() {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const conversationId = this.data.conversationId;
    if (runtime.initializingGeneration === generation) {
      return;
    }
    runtime.initializingGeneration = generation;
    const requestGuard = currentSessionGuard();
    this.clearPollTimer();
    runtime.initialized = false;
    runtime.failureCount = 0;
    runtime.lastReportedReadId = null;
    this.setData({
      loading: true,
      loadError: '',
      pollError: '',
      readError: '',
    });
    const collected: ConversationEntryView[] = [];
    let conversation: ConversationView | undefined;
    let afterId = '0';
    try {
      while (true) {
        const page = await api.listConversationEntries(
          conversationId,
          afterId,
          100,
        );
        if (
          !isLocalChatCurrent(this, runtime, generation, conversationId) ||
          !isSessionGuardCurrent(requestGuard)
        ) {
          return;
        }
        conversation = page.conversation;
        collected.push(...page.items);
        const next = page.nextAfterId;
        if (!page.hasMore || !next || compareDecimalIds(next, afterId) <= 0) {
          break;
        }
        afterId = next;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      if (conversation) {
        this.applyConversation(conversation);
      }
      this.applyEntries(collected);
      runtime.initialized = true;
      this.setData({ loading: false, initialized: true, loadError: '' });
      if (
        isLocalChatCurrent(this, runtime, generation, conversationId) &&
        isSessionGuardCurrent(requestGuard) &&
        !this.data.readOnly
      ) {
        await this.reportReadIfNeeded();
      }
      if (
        isLocalChatCurrent(this, runtime, generation, conversationId) &&
        isSessionGuardCurrent(requestGuard)
      ) {
        this.scheduleNextPoll(POLL_INTERVAL_MS);
      }
    } catch (error) {
      if (!isLocalChatCurrent(this, runtime, generation, conversationId)) {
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
        initialized: false,
        loadError: formatApiError(error, '会话消息加载失败，请稍后重试'),
      });
    } finally {
      if (runtime.initializingGeneration === generation) {
        runtime.initializingGeneration = null;
      }
    }
  },

  async pollEntries() {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    if (!runtime.active || runtime.pollingGeneration === generation || !runtime.initialized) {
      return;
    }
    const requestGuard = currentSessionGuard();
    const conversationId = this.data.conversationId;
    this.clearPollTimer();
    runtime.pollingGeneration = generation;
    let nextDelay: number | null = POLL_INTERVAL_MS;
    try {
      let afterId = this.data.lastEntryId ?? '0';
      const collected: ConversationEntryView[] = [];
      let conversation: ConversationView | undefined;
      while (true) {
        const page = await api.listConversationEntries(
          conversationId,
          afterId,
          100,
        );
        if (
          !isLocalChatCurrent(this, runtime, generation, conversationId) ||
          !isSessionGuardCurrent(requestGuard)
        ) {
          return;
        }
        conversation = page.conversation;
        collected.push(...page.items);
        const next = page.nextAfterId;
        if (!page.hasMore || !next || compareDecimalIds(next, afterId) <= 0) {
          break;
        }
        afterId = next;
      }
      runtime.failureCount = 0;
      if (conversation) {
        this.applyConversation(conversation);
      }
      this.applyEntries(collected);
      this.setData({ pollError: '', loadError: '' });
      if (!this.data.readOnly) {
        await this.reportReadIfNeeded();
      }
    } catch (error) {
      if (!isLocalChatCurrent(this, runtime, generation, conversationId)) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        nextDelay = null;
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        nextDelay = null;
        return;
      }
      if (error instanceof ApiError && error.code === 'CONVERSATION_NOT_FOUND') {
        nextDelay = null;
        this.setData({ pollError: formatApiError(error, '会话不存在或不可访问') });
      } else {
        runtime.failureCount += 1;
        const exponent = Math.min(runtime.failureCount, 4);
        nextDelay = Math.min(POLL_INTERVAL_MS * 2 ** exponent, MAX_BACKOFF_MS);
        this.setData({
          pollError: formatApiError(error, '消息同步失败，将自动重试'),
        });
      }
    } finally {
      if (runtime.pollingGeneration === generation) {
        runtime.pollingGeneration = null;
      }
      if (
        nextDelay !== null &&
        isLocalChatCurrent(this, runtime, generation, conversationId) &&
        isSessionGuardCurrent(requestGuard)
      ) {
        this.scheduleNextPoll(nextDelay);
      }
    }
  },

  async reportReadIfNeeded() {
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    if (
      !runtime.active ||
      this.data.readOnly ||
      !runtime.initialized ||
      runtime.readingGeneration === generation
    ) {
      return;
    }
    const maxId = this.data.lastEntryId;
    if (!maxId) {
      return;
    }
    if (
      runtime.lastReportedReadId &&
      compareDecimalIds(maxId, runtime.lastReportedReadId) <= 0
    ) {
      return;
    }
    const requestGuard = currentSessionGuard();
    const conversationId = this.data.conversationId;
    runtime.readingGeneration = generation;
    let reported = false;
    try {
      let target = maxId;
      while (
        isLocalChatCurrent(this, runtime, generation, conversationId) &&
        isSessionGuardCurrent(requestGuard) &&
        !this.data.readOnly &&
        target
      ) {
        const result = await api.markConversationRead(conversationId, target);
        if (
          !isLocalChatCurrent(this, runtime, generation, conversationId) ||
          !isSessionGuardCurrent(requestGuard)
        ) {
          return;
        }
        runtime.lastReportedReadId =
          compareDecimalIds(result.lastReadEntryId, target) >= 0
            ? result.lastReadEntryId
            : target;
        this.setData({ readError: '' });
        reported = true;
        const latest = this.data.lastEntryId;
        if (!latest || compareDecimalIds(latest, runtime.lastReportedReadId) <= 0) {
          break;
        }
        target = latest;
      }
      if (
        reported &&
        isLocalChatCurrent(this, runtime, generation, conversationId) &&
        isSessionGuardCurrent(requestGuard)
      ) {
        // Refresh from the server aggregate; the coordinator is token/user/epoch guarded.
        await refreshMessagesTabBadge();
      }
    } catch (error) {
      if (!isLocalChatCurrent(this, runtime, generation, conversationId)) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') {
        this.refreshComposer({
          readOnly: true,
          sendAllowed: false,
          sendBlockedNotice: '账号已被封禁，仅可查看历史消息，不能发送新消息。',
        });
        return;
      }
      this.setData({
        readError: formatApiError(error, '已读状态同步失败，将自动重试'),
      });
    } finally {
      if (runtime.readingGeneration === generation) {
        runtime.readingGeneration = null;
      }
    }
  },

  handleAuthError(error, requestGuard) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        if (!error.tokenInvalidated && !isSessionGuardCurrent(requestGuard)) {
          return false;
        }
        runtimeFor(this).active = false;
        clearSessionState(true);
        wx.reLaunch({ url: LOGIN_ROUTE });
        return true;
      }
      if (error.code === 'VERIFICATION_REQUIRED') {
        if (!isSessionGuardCurrent(requestGuard)) {
          return false;
        }
        runtimeFor(this).active = false;
        wx.redirectTo({ url: VERIFICATION_ROUTE });
        return true;
      }
    }
    return false;
  },

  async onRetryLoadTap() {
    await this.onShow();
  },

  async onRetryPollTap() {
    const runtime = runtimeFor(this);
    runtime.failureCount = 0;
    this.setData({ pollError: '' });
    this.clearPollTimer();
    await this.pollEntries();
  },

  async onRetryReadTap() {
    await this.reportReadIfNeeded();
  },

  onDraftInput(event) {
    const draft = event.detail.value;
    const pending = runtimeFor(this).manager.peek();
    const mismatch = Boolean(pending && pending.body !== draft.trim());
    const validation = validateMessageDraft(draft);
    let feedback = '';
    let feedbackKind: 'error' | '' = '';
    if (mismatch) {
      feedback = '上一条消息发送结果未知，请恢复原内容重试，或等待同步确认。';
      feedbackKind = 'error';
    } else if (!validation.ok && validation.length > 0) {
      feedback = validation.message;
      feedbackKind = 'error';
    }
    this.refreshComposer({ draft, feedback, feedbackKind });
  },

  async onSendTap() {
    if (this.data.sending) {
      return;
    }
    if (!this.data.sendAllowed) {
      this.setData({
        feedback: this.data.sendBlockedNotice || '当前不可发送消息',
        feedbackKind: 'error',
      });
      return;
    }
    const validation = validateMessageDraft(this.data.draft);
    if (!validation.ok) {
      this.setData({ feedback: validation.message, feedbackKind: 'error' });
      return;
    }
    const runtime = runtimeFor(this);
    const generation = runtime.generation;
    const conversationId = this.data.conversationId;
    const requestGuard = currentSessionGuard();
    const prepared = runtime.manager.prepare(validation.body);
    if (prepared.kind === 'mismatch') {
      this.setData({
        feedback: '上一条消息发送结果未知，请恢复原内容重试，或等待同步确认。',
        feedbackKind: 'error',
      });
      return;
    }
    this.refreshComposer({ sending: true, feedback: '', feedbackKind: '' });
    try {
      const entry = await api.sendMessage(
        conversationId,
        prepared.intent.body,
        prepared.intent.clientMessageId,
      );
      if (
        !isLocalChatCurrent(this, runtime, generation, conversationId) ||
        !isSessionGuardCurrent(requestGuard)
      ) {
        return;
      }
      const shouldClear = this.data.draft.trim() === prepared.intent.body;
      runtime.manager.settle(prepared.intent.clientMessageId);
      this.refreshComposer({
        sending: false,
        feedback: '',
        feedbackKind: '',
        ...(shouldClear ? { draft: '' } : {}),
      });
      this.applyEntries([entry]);
      if (!this.data.readOnly) {
        await this.reportReadIfNeeded();
      }
    } catch (error) {
      if (!isLocalChatCurrent(this, runtime, generation, conversationId)) {
        return;
      }
      if (this.handleAuthError(error, requestGuard)) {
        this.refreshComposer({ sending: false });
        return;
      }
      if (!isSessionGuardCurrent(requestGuard)) {
        return;
      }
      const stillPending =
        runtime.manager.peek()?.clientMessageId === prepared.intent.clientMessageId;
      if (!stillPending) {
        // Polling already received and displayed this entry with the same clientMessageId.
        this.refreshComposer({ sending: false, feedback: '', feedbackKind: '' });
        return;
      }
      if (isRetryableMessageError(error)) {
        this.refreshComposer({
          sending: false,
          feedback: `${formatApiError(
            error,
            '发送结果未知，消息草稿已保留',
          )}。消息草稿已保留，可点击“重试发送”沿用同一发送标识。`,
          feedbackKind: 'error',
        });
        return;
      }
      runtime.manager.settle(prepared.intent.clientMessageId);
      const message = formatApiError(error, '消息发送失败，请稍后重试');
      if (error instanceof ApiError && error.code === 'ACCOUNT_BANNED') {
        this.refreshComposer({
          sending: false,
          readOnly: true,
          sendAllowed: false,
          sendBlockedNotice: '账号已被封禁，仅可查看历史消息，不能发送新消息。',
          feedback: message,
          feedbackKind: 'error',
        });
      } else if (error instanceof ApiError && error.code === 'CONVERSATION_READ_ONLY') {
        this.refreshComposer({
          sending: false,
          sendAllowed: false,
          sendBlockedNotice: '该书已不在售，无法继续发送消息',
          feedback: message,
          feedbackKind: 'error',
        });
      } else {
        this.refreshComposer({
          sending: false,
          feedback: message,
          feedbackKind: 'error',
        });
      }
    }
  },

  onListingTap() {
    const conversation = this.data.conversation;
    if (!conversation || !conversation.canOpenDetail) {
      return;
    }
    wx.navigateTo({
      url: `/pages/detail/index?id=${encodeURIComponent(conversation.listingId)}`,
    });
  },

  onListingCoverError() {
    const conversation = this.data.conversation;
    if (
      !conversation ||
      !conversation.listingFallbackCover ||
      conversation.listingCover === conversation.listingFallbackCover
    ) {
      return;
    }
    this.setData({
      conversation: { ...conversation, listingCover: conversation.listingFallbackCover },
    });
  },

  onReportUserTap() {
    const counterpartId = this.data.conversation?.counterpartId;
    if (this.data.readOnly || !counterpartId) {
      return;
    }
    wx.navigateTo({
      url: `/pages/report/index?targetType=USER&targetId=${encodeURIComponent(counterpartId)}`,
    });
  },

  onReportMessageTap(event) {
    const id = event.currentTarget.dataset.id;
    if (this.data.readOnly || !id) {
      return;
    }
    wx.navigateTo({
      url: `/pages/report/index?targetType=MESSAGE&targetId=${encodeURIComponent(id)}`,
    });
  },

  onMessageScroll(event) {
    const { scrollTop, scrollHeight, clientHeight } = event.detail ?? {};
    if (
      typeof scrollTop !== 'number' ||
      typeof scrollHeight !== 'number' ||
      typeof clientHeight !== 'number'
    ) {
      return;
    }
    runtimeFor(this).followingLatest =
      scrollTop + clientHeight >= scrollHeight - LATEST_BOTTOM_THRESHOLD_PX;
  },
});
