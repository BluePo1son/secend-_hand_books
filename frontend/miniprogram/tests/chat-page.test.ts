import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ConversationEntryView,
  ConversationView,
  ListingStatus,
} from '../miniprogram/services/api';
import type { PublicUser } from '../miniprogram/services/api-client';

interface ChatData {
  conversationId: string;
  conversation: {
    id: string;
    counterpartName: string;
    listingCover: string;
    listingFallbackCover: string;
    listingTitle: string;
    listingStatusLabel: string;
    canOpenDetail: boolean;
  } | null;
  entries: Array<{
    id: string;
    kind: string;
    isMine: boolean;
    avatar: string;
    body: string;
    card: { statusLabel: string; locationName: string; note: string } | null;
  }>;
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

interface ChatPageInstance {
  data: ChatData;
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { id?: string }): void;
  onShow(): Promise<void>;
  onHide(): void;
  onUnload(): void;
  pollEntries(): Promise<void>;
  onRetryLoadTap(): Promise<void>;
  onRetryPollTap(): Promise<void>;
  onRetryReadTap(): Promise<void>;
  onDraftInput(event: { detail: { value: string } }): void;
  onSendTap(): Promise<void>;
  onListingTap(): void;
  onListingCoverError(): void;
  onMessageScroll(event: {
    detail: { scrollTop: number; scrollHeight: number; clientHeight: number };
  }): void;
  applyEntries(items: ConversationEntryView[]): void;
  reportReadIfNeeded(): Promise<void>;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: Record<string, unknown>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

const buyer: PublicUser = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_sun',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
};

function makeConversation(overrides: Partial<ConversationView> = {}): ConversationView {
  return {
    id: 'conversation-1',
    listingId: 'listing-1',
    buyerId: buyer.id,
    sellerId: 'seller-1',
    isDraft: false,
    lastEntryId: '10',
    lastEntryAt: '2026-12-23T02:00:00.000Z',
    lastEntryKind: 'TEXT',
    lastEntryPreview: '好的，今晚七点方便吗？',
    unreadCount: 1,
    listing: {
      id: 'listing-1',
      title: '高等数学（第七版）上册',
      priceCents: 2800,
      status: 'ON_SALE',
      category: 'TEXTBOOK',
      coverPlaceholder: 'cover_textbook',
    },
    counterpart: {
      id: 'seller-1',
      nickname: '林同学',
      avatarKey: 'avatar_leaf',
    },
    ...overrides,
  };
}

function makeEntry(
  id: string,
  actorUserId: string,
  body: string,
  overrides: Partial<ConversationEntryView> = {},
): ConversationEntryView {
  return {
    id,
    kind: 'TEXT',
    actorUserId,
    body,
    clientMessageId: null,
    reservationId: null,
    cardSnapshot: null,
    createdAt: '2026-12-23T02:00:00.000Z',
    ...overrides,
  };
}

function entriesResponse(
  items: ConversationEntryView[],
  conversation: ConversationView,
  nextAfterId: string | null,
  hasMore: boolean,
) {
  return {
    statusCode: 200,
    data: {
      data: { items, nextAfterId, hasMore },
      meta: { conversation },
    },
  };
}

let definition: Omit<ChatPageInstance, 'data' | 'setData'> & { data: ChatData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let reply: (request: RequestOptions) => void;
let navigation: string[];
let setBadge: ReturnType<typeof vi.fn>;
let removeBadge: ReturnType<typeof vi.fn>;

function createPage(): ChatPageInstance {
  const page = Object.create(definition) as ChatPageInstance;
  page.data = { ...definition.data, entries: [] };
  page.setData = (patch) => Object.assign(page.data, patch);
  page.onLoad({ id: 'conversation-1' });
  return page;
}

function serveMe(user: PublicUser | Record<string, unknown> = buyer) {
  return (request: RequestOptions) => {
    if (request.url.endsWith('/me')) {
      request.success({ statusCode: 200, data: { data: user } });
      return true;
    }
    return false;
  };
}

function requestsTo(fragment: string, method?: string): RequestOptions[] {
  return requests.filter(
    (request) => request.url.includes(fragment) && (!method || request.method === method),
  );
}

function lastRequest(fragment: string, method?: string): RequestOptions | undefined {
  const matched = requestsTo(fragment, method);
  return matched[matched.length - 1];
}

function afterIdOf(request: RequestOptions): string | null {
  return /[?&]afterId=([^&]+)/.exec(request.url)?.[1] ?? null;
}

function serveReadSuccess(request: RequestOptions): boolean {
  if (request.url.endsWith('/read')) {
    expect(request.method).toBe('POST');
    request.success({
      statusCode: 200,
      data: {
        data: {
          conversationId: 'conversation-1',
          lastReadEntryId: request.data?.lastReadEntryId,
          unreadCount: 0,
        },
      },
    });
    return true;
  }
  return false;
}

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  navigation = [];
  setBadge = vi.fn();
  removeBadge = vi.fn();
  reply = () => {
    throw new Error('Unexpected request');
  };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => {
    definition = value;
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
    redirectTo: ({ url }: { url: string }) => navigation.push(`redirect:${url}`),
    navigateTo: ({ url }: { url: string }) => navigation.push(`navigate:${url}`),
    showToast: vi.fn(),
    setTabBarBadge: setBadge,
    removeTabBarBadge: removeBadge,
  };
  await import('../miniprogram/pages/chat/index');
});

afterEach(() => {
  vi.useRealTimers();
});

async function loadWithSingleEntry(
  conversation: ConversationView = makeConversation(),
  user: PublicUser | Record<string, unknown> = buyer,
  entry: ConversationEntryView = makeEntry('10', 'seller-1', '同学你好，这本书还在吗？'),
): Promise<ChatPageInstance> {
  reply = (request) => {
    if (request.url.endsWith('/me')) {
      request.success({ statusCode: 200, data: { data: user } });
    } else if (serveReadSuccess(request)) {
      return;
    } else if (request.method === 'GET' && request.url.includes('/entries')) {
      request.success(entriesResponse([entry], conversation, entry.id, false));
    } else {
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    }
  };
  const page = createPage();
  await page.onShow();
  return page;
}

describe('conversation chat page', () => {
  it('backfills all pages with opaque decimal ids, renders reservation cards, and reports the displayed max id as read', async () => {
    const conversation = makeConversation();
    const cardEntry: ConversationEntryView = {
      ...makeEntry('9007199254740994', 'buyer-1', ''),
      kind: 'RESERVATION_CARD',
      body: null,
      reservationId: 'reservation-1',
      cardSnapshot: {
        slotStart: '2026-12-24T11:00:00.000Z',
        slotEnd: '2026-12-24T11:30:00.000Z',
        locationName: '图书馆门口',
        note: '当面验书',
        status: 'PENDING_CONFIRMATION',
      },
    };
    let readBody: Record<string, unknown> | undefined;
    reply = (request) => {
      if (serveMe()(request)) return;
      if (serveReadSuccess(request)) {
        readBody = request.data;
        return;
      }
      const afterId = afterIdOf(request);
      if (afterId === '0') {
        request.success(
          entriesResponse(
            [
              makeEntry('9007199254740992', 'seller-1', '第一条'),
              makeEntry('9007199254740993', 'buyer-1', '第二条'),
            ],
            conversation,
            '9007199254740993',
            true,
          ),
        );
      } else if (afterId === '9007199254740993') {
        request.success(
          entriesResponse([cardEntry], conversation, '9007199254740994', false),
        );
      } else {
        throw new Error(`Unexpected afterId ${afterId}`);
      }
    };
    const page = createPage();

    await page.onShow();

    expect(page.data.entries.map((entry) => entry.id)).toEqual([
      '9007199254740992',
      '9007199254740993',
      '9007199254740994',
    ]);
    expect(page.data.entries[0]).toMatchObject({
      isMine: false,
      body: '第一条',
      avatar: '/assets/avatars/avatar_leaf.png',
    });
    expect(page.data.entries[1]).toMatchObject({
      isMine: true,
      body: '第二条',
      avatar: '/assets/avatars/avatar_sun.png',
    });
    expect(page.data.entries[2]).toMatchObject({
      kind: 'RESERVATION_CARD',
      card: { statusLabel: '待确认', locationName: '图书馆门口', note: '当面验书' },
    });
    expect(page.data).toMatchObject({
      loading: false,
      initialized: true,
      loadError: '',
      sendAllowed: true,
      readOnly: false,
      conversation: {
        counterpartName: '林同学',
        listingTitle: '高等数学（第七版）上册',
        listingStatusLabel: '在售',
      },
    });
    expect(requestsTo('/entries', 'GET').map(afterIdOf)).toEqual([
      '0',
      '9007199254740993',
    ]);
    expect(readBody).toEqual({ lastReadEntryId: '9007199254740994' });
    expect(page.data.scrollIntoView).toBe('msg-9007199254740994');
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it('polls incrementally while visible, deduplicates entries, reports new read cursor, and stops after onHide', async () => {
    const conversation = makeConversation();
    const page = await loadWithSingleEntry(conversation);
    expect(requestsTo('/read', 'POST')).toHaveLength(1);
    const beforePoll = requestsTo('/entries', 'GET').length;
    reply = (request) => {
      if (serveReadSuccess(request)) return;
      if (request.method === 'GET' && request.url.includes('/entries')) {
        expect(afterIdOf(request)).toBe('10');
        request.success(
          entriesResponse(
            [
              makeEntry('11', 'seller-1', '新回复'),
              makeEntry('11', 'seller-1', '重复条目'),
              makeEntry('12', 'buyer-1', '我的回复'),
            ],
            conversation,
            '12',
            false,
          ),
        );
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };

    await vi.advanceTimersByTimeAsync(4000);

    expect(requestsTo('/entries', 'GET')).toHaveLength(beforePoll + 1);
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11', '12']);
    expect(page.data.lastEntryId).toBe('12');
    expect(lastRequest('/read', 'POST')?.data).toEqual({ lastReadEntryId: '12' });

    page.onHide();
    const afterHideRequests = requests.length;
    await vi.advanceTimersByTimeAsync(12000);
    expect(requests).toHaveLength(afterHideRequests);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('backs off polling after a transient failure and recovers without discarding history', async () => {
    const conversation = makeConversation();
    const page = await loadWithSingleEntry(conversation);
    let pollAttempts = 0;
    reply = (request) => {
      if (serveReadSuccess(request)) return;
      if (request.method === 'GET' && request.url.includes('/entries')) {
        pollAttempts += 1;
        if (pollAttempts === 1) {
          request.fail({ errMsg: 'request:fail timeout' });
        } else {
          request.success(
            entriesResponse([makeEntry('11', 'seller-1', '恢复后的消息')], conversation, '11', false),
          );
        }
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };

    await vi.advanceTimersByTimeAsync(4000);
    expect(pollAttempts).toBe(1);
    expect(page.data.pollError).toContain('无法连接后端服务');
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10']);

    await vi.advanceTimersByTimeAsync(4000);
    expect(pollAttempts).toBe(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(pollAttempts).toBe(2);
    expect(page.data.pollError).toBe('');
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11']);
  });

  it('sends a trimmed Unicode message once, clears the draft, and gives the next message a new client id', async () => {
    const conversation = makeConversation();
    const page = await loadWithSingleEntry(conversation);
    const sentBodies: Array<Record<string, unknown>> = [];
    reply = (request) => {
      if (serveReadSuccess(request)) return;
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        sentBodies.push(request.data ?? {});
        const body = String(request.data?.body);
        const clientMessageId = String(request.data?.clientMessageId);
        request.success({
          statusCode: 201,
          data: {
            data: makeEntry(String(100 + sentBodies.length), buyer.id, body, {
              clientMessageId,
            }),
          },
        });
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };

    page.onDraftInput({ detail: { value: '  你好 📚  ' } });
    expect(page.data).toMatchObject({ canSend: true, messageLength: 4 });
    await page.onSendTap();

    expect(sentBodies).toHaveLength(1);
    expect(sentBodies[0].body).toBe('你好 📚');
    expect(sentBodies[0].clientMessageId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(page.data).toMatchObject({
      draft: '',
      sending: false,
      hasPendingSend: false,
      canSend: false,
      feedbackKind: '',
    });
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '101']);
    expect(lastRequest('/read', 'POST')?.data).toEqual({ lastReadEntryId: '101' });

    page.onDraftInput({ detail: { value: '今晚七点见' } });
    await page.onSendTap();
    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[1].clientMessageId).not.toBe(sentBodies[0].clientMessageId);
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '101', '102']);
  });

  it('keeps draft and reuses the same clientMessageId after an unknown send result, blocks changed content, then allocates a new id', async () => {
    const conversation = makeConversation();
    const page = await loadWithSingleEntry(conversation);
    const sendKeys: string[] = [];
    let attempt = 0;
    reply = (request) => {
      if (serveReadSuccess(request)) return;
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        attempt += 1;
        sendKeys.push(String(request.data?.clientMessageId));
        if (attempt === 1) {
          request.fail({ errMsg: 'request:fail timeout' });
        } else {
          request.success({
            statusCode: 201,
            data: {
              data: makeEntry(String(20 + attempt), buyer.id, String(request.data?.body), {
                clientMessageId: String(request.data?.clientMessageId),
              }),
            },
          });
        }
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    page.onDraftInput({ detail: { value: '你还在吗' } });
    await page.onSendTap();
    expect(page.data).toMatchObject({
      draft: '你还在吗',
      sending: false,
      hasPendingSend: true,
      feedbackKind: 'error',
    });
    expect(sendKeys).toHaveLength(1);

    page.onDraftInput({ detail: { value: '改成别的问题' } });
    expect(page.data.canSend).toBe(false);
    await page.onSendTap();
    expect(sendKeys).toHaveLength(1);
    expect(page.data.feedback).toContain('结果未知');

    page.onDraftInput({ detail: { value: '你还在吗' } });
    expect(page.data.canSend).toBe(true);
    await page.onSendTap();
    expect(sendKeys).toHaveLength(2);
    expect(sendKeys[1]).toBe(sendKeys[0]);
    expect(page.data).toMatchObject({ draft: '', hasPendingSend: false, feedbackKind: '' });

    page.onDraftInput({ detail: { value: '下一条新消息' } });
    await page.onSendTap();
    expect(sendKeys).toHaveLength(3);
    expect(sendKeys[2]).not.toBe(sendKeys[0]);
  });

  it('clears an unknown pending send when polling receives the entry with the same clientMessageId', async () => {
    const conversation = makeConversation();
    const page = await loadWithSingleEntry(conversation);
    let failedClientId = '';
    reply = (request) => {
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        failedClientId = String(request.data?.clientMessageId);
        request.fail({ errMsg: 'request:fail timeout' });
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    page.onDraftInput({ detail: { value: '其实已经发出去了' } });
    await page.onSendTap();
    expect(page.data.hasPendingSend).toBe(true);

    reply = (request) => {
      if (serveReadSuccess(request)) return;
      if (request.method === 'GET' && request.url.includes('/entries')) {
        request.success(
          entriesResponse(
            [
              makeEntry('11', buyer.id, '其实已经发出去了', {
                clientMessageId: failedClientId,
              }),
            ],
            conversation,
            '11',
            false,
          ),
        );
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    await vi.advanceTimersByTimeAsync(4000);

    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11']);
    expect(page.data).toMatchObject({
      draft: '',
      hasPendingSend: false,
      canSend: false,
      feedback: '',
    });
    expect(requestsTo('/messages', 'POST')).toHaveLength(1);
    expect(lastRequest('/read', 'POST')?.data).toEqual({ lastReadEntryId: '11' });
  });

  it('treats definite 4xx send errors as final, keeps the draft, and disables composer for read-only listings', async () => {
    const page = await loadWithSingleEntry(makeConversation());
    reply = (request) => {
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        request.success({
          statusCode: 409,
          data: {
            error: {
              code: 'CONVERSATION_READ_ONLY',
              message: '当前会话只读',
              requestId: 'req-readonly',
            },
          },
        });
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    page.onDraftInput({ detail: { value: '这条不会发出' } });
    await page.onSendTap();
    expect(page.data).toMatchObject({
      draft: '这条不会发出',
      hasPendingSend: false,
      sendAllowed: false,
      canSend: false,
      sendBlockedNotice: '该书已不在售，无法继续发送消息',
      feedbackKind: 'error',
    });
    expect(page.data.feedback).toContain('req-readonly');
  });

  it('keeps closed-listing history readable, blocks sending, and hides detail navigation for REMOVED listings', async () => {
    let closed = makeConversation({
      listing: { ...makeConversation().listing, status: 'DELISTED' as ListingStatus },
    });
    const page = await loadWithSingleEntry(closed);
    expect(page.data).toMatchObject({
      sendAllowed: false,
      sendBlockedNotice: '该书已不在售，无法继续发送消息',
      canSend: false,
    });
    expect(page.data.entries).toHaveLength(1);
    page.onDraftInput({ detail: { value: '还能发吗' } });
    expect(page.data.canSend).toBe(false);
    await page.onSendTap();
    expect(requestsTo('/messages', 'POST')).toHaveLength(0);
    page.onListingTap();
    expect(navigation).toEqual(['navigate:/pages/detail/index?id=listing-1']);

    closed = makeConversation({
      listing: { ...makeConversation().listing, status: 'REMOVED' },
    });
    const removedPage = await loadWithSingleEntry(closed);
    expect(removedPage.data.conversation?.canOpenDetail).toBe(false);
    removedPage.onListingTap();
    expect(navigation).toHaveLength(1);
  });

  it('switches the chat listing cover to the platform fallback after a runtime image error', async () => {
    const base = makeConversation();
    const sellerCover = makeConversation({
      listing: {
        ...base.listing,
        coverSource: 'SELLER',
        coverImageKey: '/uploads/listings/seller-1/a.jpg',
      },
    });
    const page = await loadWithSingleEntry(sellerCover);
    expect(page.data.conversation).toMatchObject({
      listingCover: 'http://127.0.0.1:3000/uploads/listings/seller-1/a.jpg',
      listingFallbackCover: '/assets/covers/real_gaoshu.jpg',
    });

    page.onListingCoverError();

    expect(page.data.conversation?.listingCover).toBe('/assets/covers/real_gaoshu.jpg');
  });

  it('lets a banned verified user read history without advancing read or sending', async () => {
    const page = await loadWithSingleEntry(
      makeConversation(),
      { ...buyer, status: 'BANNED' },
    );
    expect(page.data).toMatchObject({
      readOnly: true,
      sendAllowed: false,
      entries: [{ id: '10', body: '同学你好，这本书还在吗？' }],
    });
    expect(page.data.sendBlockedNotice).toContain('封禁');
    expect(requestsTo('/read', 'POST')).toHaveLength(0);
    page.onDraftInput({ detail: { value: '封禁用户不能发' } });
    await page.onSendTap();
    expect(requestsTo('/messages', 'POST')).toHaveLength(0);
  });

  it('shows an initial load error with retry and resumes polling after successful retry', async () => {
    let attempts = 0;
    reply = (request) => {
      if (serveMe()(request)) return;
      if (serveReadSuccess(request)) return;
      if (request.url.endsWith('/conversations?limit=1')) {
        request.success({
          statusCode: 200,
          data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 0 } },
        });
        return;
      }
      if (request.method === 'GET' && request.url.includes('/entries')) {
        attempts += 1;
        if (attempts === 1) {
          request.fail({ errMsg: 'request:fail' });
        } else {
          request.success(
            entriesResponse(
              [makeEntry('10', 'seller-1', '重试后加载')],
              makeConversation(),
              '10',
              false,
            ),
          );
        }
      }
    };
    const page = createPage();
    await page.onShow();
    expect(page.data).toMatchObject({ loading: false, initialized: false });
    expect(page.data.loadError).toContain('无法连接后端服务');
    expect(page.data.entries).toEqual([]);

    await page.onRetryLoadTap();
    expect(page.data).toMatchObject({ loading: false, initialized: true, loadError: '' });
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10']);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it('keeps a valid 500-character trimmed message intact even when raw input has leading whitespace', async () => {
    const page = await loadWithSingleEntry(makeConversation());
    const bodies: string[] = [];
    reply = (request) => {
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        bodies.push(String(request.data?.body));
        request.success({
          statusCode: 201,
          data: {
            data: makeEntry('11', buyer.id, String(request.data?.body), {
              clientMessageId: String(request.data?.clientMessageId),
            }),
          },
        });
      } else if (serveReadSuccess(request)) {
        return;
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    const validBody = 'a'.repeat(500);
    page.onDraftInput({ detail: { value: `${' '.repeat(10)}${validBody}` } });
    expect(page.data).toMatchObject({ messageLength: 500, canSend: true });

    await page.onSendTap();

    expect(bodies).toEqual([validBody]);
    expect(page.data.draft).toBe('');

    page.onDraftInput({ detail: { value: ` ${'b'.repeat(501)} ` } });
    expect(page.data).toMatchObject({ messageLength: 501, canSend: false });
    expect(page.data.feedback).toContain('500');
    await page.onSendTap();
    expect(bodies).toHaveLength(1);
    expect(page.data.draft).toContain('b'.repeat(501));
  });

  it('restores active polling and read reporting when retrying after the /me guard failed', async () => {
    let meAttempts = 0;
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        meAttempts += 1;
        if (meAttempts === 1) {
          request.fail({ errMsg: 'request:fail timeout' });
        } else {
          request.success({ statusCode: 200, data: { data: buyer } });
        }
        return;
      }
      if (serveReadSuccess(request)) return;
      if (request.method === 'GET' && request.url.includes('/entries')) {
        request.success(
          entriesResponse(
            [makeEntry('10', 'seller-1', '守卫重试后加载')],
            makeConversation(),
            '10',
            false,
          ),
        );
        return;
      }
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    };
    const page = createPage();

    await page.onShow();
    expect(page.data).toMatchObject({ initialized: false, loading: false, entries: [] });
    expect(page.data.loadError).toContain('无法连接后端服务');
    expect(requestsTo('/read', 'POST')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);

    await page.onRetryLoadTap();

    expect(meAttempts).toBe(2);
    expect(page.data).toMatchObject({ initialized: true, loading: false, loadError: '' });
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10']);
    expect(lastRequest('/read', 'POST')?.data).toEqual({ lastReadEntryId: '10' });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it('does not report a late POST timeout as a failed draft after polling already confirmed the message', async () => {
    const page = await loadWithSingleEntry(makeConversation());
    const conversation = makeConversation();
    let delayedPost: RequestOptions | undefined;
    reply = (request) => {
      if (serveReadSuccess(request)) return;
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        delayedPost = request;
        return;
      }
      if (request.method === 'GET' && request.url.includes('/entries')) {
        expect(afterIdOf(request)).toBe('10');
        request.success(
          entriesResponse(
            [
              makeEntry('11', buyer.id, '服务端已收但响应很慢', {
                clientMessageId: String(delayedPost?.data?.clientMessageId),
              }),
            ],
            conversation,
            '11',
            false,
          ),
        );
        return;
      }
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    };
    page.onDraftInput({ detail: { value: '服务端已收但响应很慢' } });
    const submitting = page.onSendTap();
    expect(delayedPost).toBeDefined();

    await vi.advanceTimersByTimeAsync(4000);
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11']);
    expect(page.data).toMatchObject({ draft: '', hasPendingSend: false, sending: true });

    delayedPost?.fail({ errMsg: 'request:fail timeout' });
    await submitting;

    expect(page.data).toMatchObject({
      sending: false,
      draft: '',
      hasPendingSend: false,
      feedback: '',
      feedbackKind: '',
    });
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11']);
    expect(requestsTo('/messages', 'POST')).toHaveLength(1);
  });

  it('switches to read-only immediately when a send reports the account was banned mid-session', async () => {
    const page = await loadWithSingleEntry(makeConversation());
    reply = (request) => {
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        request.success({
          statusCode: 403,
          data: {
            error: {
              code: 'ACCOUNT_BANNED',
              message: '账号已被限制',
              requestId: 'req-mid-ban',
            },
          },
        });
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    page.onDraftInput({ detail: { value: '封禁后不应继续尝试' } });
    const readsBefore = requestsTo('/read', 'POST').length;

    await page.onSendTap();

    expect(page.data).toMatchObject({
      readOnly: true,
      sendAllowed: false,
      canSend: false,
      hasPendingSend: false,
      draft: '封禁后不应继续尝试',
      feedbackKind: 'error',
    });
    expect(page.data.sendBlockedNotice).toContain('封禁');
    expect(page.data.feedback).toContain('req-mid-ban');
    expect(requestsTo('/read', 'POST')).toHaveLength(readsBefore);
  });

  it('reports a newer displayed id if another entry arrives while a read report is in flight', async () => {
    const page = await loadWithSingleEntry(makeConversation());
    const readRequests: RequestOptions[] = [];
    reply = (request) => {
      if (request.method === 'POST' && request.url.endsWith('/read')) {
        readRequests.push(request);
        if (readRequests.length > 1) {
          request.success({
            statusCode: 200,
            data: {
              data: {
                conversationId: 'conversation-1',
                lastReadEntryId: request.data?.lastReadEntryId,
                unreadCount: 0,
              },
            },
          });
        }
        return;
      }
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    };
    page.applyEntries([makeEntry('11', 'seller-1', '新到的第一条')]);
    const reporting = page.reportReadIfNeeded();
    expect(readRequests).toHaveLength(1);
    expect(readRequests[0].data).toEqual({ lastReadEntryId: '11' });

    page.applyEntries([makeEntry('12', 'seller-1', '上报途中又来一条')]);
    await page.reportReadIfNeeded();
    expect(readRequests).toHaveLength(1);
    readRequests[0].success({
      statusCode: 200,
      data: {
        data: { conversationId: 'conversation-1', lastReadEntryId: '11', unreadCount: 1 },
      },
    });
    await reporting;

    expect(readRequests).toHaveLength(2);
    expect(readRequests[1].data).toEqual({ lastReadEntryId: '12' });
  });

  it('clears the guard error overlay and resumes normal polling after a later /me failure on an initialized chat', async () => {
    const conversation = makeConversation();
    let failMe = false;
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        if (failMe) {
          request.fail({ errMsg: 'request:fail timeout' });
        } else {
          request.success({ statusCode: 200, data: { data: buyer } });
        }
        return;
      }
      if (serveReadSuccess(request)) return;
      if (request.method === 'GET' && request.url.includes('/entries')) {
        if (afterIdOf(request) === '10') {
          request.success(
            entriesResponse(
              [makeEntry('11', 'seller-1', '重试后应可见并可已读')],
              conversation,
              '11',
              false,
            ),
          );
        } else {
          request.success(
            entriesResponse(
              [makeEntry('10', 'seller-1', '原来的历史')],
              conversation,
              '10',
              false,
            ),
          );
        }
        return;
      }
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    };
    const page = createPage();
    await page.onShow();
    expect(page.data).toMatchObject({ initialized: true, loadError: '', entries: [{ id: '10' }] });
    page.onHide();

    failMe = true;
    await page.onShow();
    expect(page.data.loadError).toContain('无法连接后端服务');
    expect(lastRequest('/read', 'POST')?.data).toEqual({ lastReadEntryId: '10' });
    expect(vi.getTimerCount()).toBe(0);

    failMe = false;
    await page.onRetryLoadTap();
    expect(page.data).toMatchObject({ initialized: true, loadError: '', pollError: '' });
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11']);
    expect(lastRequest('/read', 'POST')?.data).toEqual({ lastReadEntryId: '11' });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
  });

  it('auto-follows new messages only while the user was near the bottom of the scroll view', async () => {
    const conversation = makeConversation();
    const page = await loadWithSingleEntry(conversation);
    expect(page.data.scrollIntoView).toBe('msg-10');
    let nextId = 10;
    reply = (request) => {
      if (serveReadSuccess(request)) return;
      if (request.method === 'GET' && request.url.includes('/entries')) {
        nextId += 1;
        const incoming = makeEntry(String(nextId), 'seller-1', `新消息 ${nextId}`);
        request.success(entriesResponse([incoming], conversation, incoming.id, false));
        return;
      }
      throw new Error(`Unexpected ${request.method} ${request.url}`);
    };

    await vi.advanceTimersByTimeAsync(4000);
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11']);
    expect(page.data.scrollIntoView).toBe('msg-11');

    // User scrolled up to read history: incoming messages must not yank the viewport back down.
    page.onMessageScroll({
      detail: { scrollTop: 120, scrollHeight: 1200, clientHeight: 500 },
    });
    await vi.advanceTimersByTimeAsync(4000);
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11', '12']);
    expect(page.data.scrollIntoView).toBe('msg-11');

    // Once the user returns within the bottom threshold, following resumes.
    page.onMessageScroll({
      detail: { scrollTop: 680, scrollHeight: 1200, clientHeight: 500 },
    });
    await vi.advanceTimersByTimeAsync(4000);
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10', '11', '12', '13']);
    expect(page.data.scrollIntoView).toBe('msg-13');
  });

  it('refreshes the Tab badge through a guarded GET /conversations?limit=1 only after a successful read', async () => {
    const pendingReads: RequestOptions[] = [];
    const pendingBadge: RequestOptions[] = [];
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: buyer } });
      } else if (request.method === 'GET' && request.url.includes('/entries')) {
        request.success(
          entriesResponse(
            [makeEntry('10', 'seller-1', '新消息')],
            makeConversation(),
            '10',
            false,
          ),
        );
      } else if (request.method === 'POST' && request.url.endsWith('/read')) {
        pendingReads.push(request);
      } else if (request.method === 'GET' && request.url.endsWith('/conversations?limit=1')) {
        pendingBadge.push(request);
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    const page = createPage();
    const showing = page.onShow();
    await vi.advanceTimersByTimeAsync(0);
    expect(pendingReads).toHaveLength(1);
    expect(pendingBadge).toHaveLength(0);
    expect(setBadge).not.toHaveBeenCalled();

    pendingReads[0].success({
      statusCode: 200,
      data: { data: { conversationId: 'conversation-1', lastReadEntryId: '10', unreadCount: 0 } },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(pendingBadge).toHaveLength(1);
    expect(pendingBadge[0]).toMatchObject({
      method: 'GET',
      url: 'http://127.0.0.1:3000/api/v1/conversations?limit=1',
      header: { Authorization: 'Bearer buyer-token' },
    });
    expect(setBadge).not.toHaveBeenCalled();

    pendingBadge[0].success({
      statusCode: 200,
      data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 4 } },
    });
    await showing;
    expect(setBadge).toHaveBeenCalledWith(expect.objectContaining({ index: 2, text: '4' }));
  });

  it('ignores a read-triggered badge response that arrives after another account logs in', async () => {
    const pendingBadge: RequestOptions[] = [];
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: buyer } });
      } else if (request.method === 'GET' && request.url.includes('/entries')) {
        request.success(
          entriesResponse(
            [makeEntry('10', 'seller-1', '新消息')],
            makeConversation(),
            '10',
            false,
          ),
        );
      } else if (serveReadSuccess(request)) {
        return;
      } else if (request.url.endsWith('/conversations?limit=1')) {
        pendingBadge.push(request);
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    const page = createPage();
    const showing = page.onShow();
    await vi.advanceTimersByTimeAsync(0);
    expect(pendingBadge).toHaveLength(1);

    storage.set('shuxiang.session.token', 'token-b');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser({ ...buyer, id: 'buyer-b', nickname: '王同学' });
    setBadge.mockClear();
    removeBadge.mockClear();
    pendingBadge[0].success({
      statusCode: 200,
      data: { data: { items: [], nextCursor: null }, meta: { totalUnread: 9 } },
    });
    await showing;

    expect(setBadge).not.toHaveBeenCalled();
    expect(removeBadge).not.toHaveBeenCalled();
  });

  it('ignores an initial entries response that arrives after onHide', async () => {
    const pending: RequestOptions[] = [];
    reply = (request) => {
      if (request.url.endsWith('/me')) {
        request.success({ statusCode: 200, data: { data: buyer } });
      } else if (request.method === 'GET' && request.url.includes('/entries')) {
        pending.push(request);
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    const page = createPage();
    const showing = page.onShow();
    await vi.advanceTimersByTimeAsync(0);
    expect(pending).toHaveLength(1);

    page.onHide();
    pending[0].success(
      entriesResponse([makeEntry('10', 'seller-1', '隐藏后迟到')], makeConversation(), '10', false),
    );
    await showing;

    expect(page.data.entries).toEqual([]);
    expect(page.data.initialized).toBe(false);
    expect(requestsTo('/read', 'POST')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(setBadge).not.toHaveBeenCalled();
  });

  it('ignores a late send success after onHide and keeps the pending intent for idempotent retry', async () => {
    const page = await loadWithSingleEntry(makeConversation());
    let pendingSend: RequestOptions | undefined;
    reply = (request) => {
      if (request.method === 'POST' && request.url.endsWith('/messages')) {
        pendingSend = request;
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    page.onDraftInput({ detail: { value: '隐藏期间返回的消息' } });
    const sending = page.onSendTap();
    expect(pendingSend).toBeDefined();

    page.onHide();
    expect(page.data).toMatchObject({ sending: false, hasPendingSend: true, draft: '隐藏期间返回的消息' });
    pendingSend?.success({
      statusCode: 201,
      data: {
        data: makeEntry('11', buyer.id, '隐藏期间返回的消息', {
          clientMessageId: String(pendingSend?.data?.clientMessageId),
        }),
      },
    });
    await sending;

    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10']);
    expect(page.data).toMatchObject({
      draft: '隐藏期间返回的消息',
      sending: false,
      hasPendingSend: true,
      feedback: '',
      feedbackKind: '',
    });
  });

  it('ignores an old account poll 401 without redirecting or clearing the new session token', async () => {
    const page = await loadWithSingleEntry(makeConversation());
    let pendingPoll: RequestOptions | undefined;
    reply = (request) => {
      if (request.method === 'GET' && request.url.includes('/entries')) {
        pendingPoll = request;
      } else {
        throw new Error(`Unexpected ${request.method} ${request.url}`);
      }
    };
    await vi.advanceTimersByTimeAsync(4000);
    expect(pendingPoll).toBeDefined();

    storage.set('shuxiang.session.token', 'token-b');
    const { setSessionUser } = await import('../miniprogram/state/session');
    setSessionUser({ ...buyer, id: 'buyer-b', nickname: '王同学' });
    navigation = [];
    pendingPoll?.success({
      statusCode: 401,
      data: {
        error: { code: 'AUTH_INVALID_SESSION', message: '旧会话失效', requestId: 'old-poll-401' },
      },
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(storage.get('shuxiang.session.token')).toBe('token-b');
    expect(navigation).toEqual([]);
    expect(page.data.entries.map((entry) => entry.id)).toEqual(['10']);
    expect(page.data.pollError).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });
});
