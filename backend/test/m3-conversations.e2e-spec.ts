import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

describe('M3 conversations, messaging and unread (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const sellerOpenid = `fake:jest-m3-seller-${suffix}`;
  const buyerOpenid = `fake:jest-m3-buyer-${suffix}`;
  const otherOpenid = `fake:jest-m3-other-${suffix}`;
  const queryBuyerOpenid = `fake:jest-m3-query-${suffix}`;
  const unverifiedOpenid = `fake:jest-m3-unverified-${suffix}`;
  const testOpenids = [sellerOpenid, buyerOpenid, otherOpenid, queryBuyerOpenid, unverifiedOpenid];
  let sellerToken = '';
  let sellerId = '';
  let buyerToken = '';
  let buyerId = '';
  let otherToken = '';
  let queryBuyerToken = '';
  let queryBuyerId = '';
  const listingIds: string[] = [];
  let listingA = '';
  let listingB = '';
  let listingC = '';
  let conversationId = '';

  async function createStudent(openid: string, verified = true): Promise<{ token: string; id: string }> {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: openid.replace(/^fake:/, '') })
      .expect(200);
    const id = login.body.data.user.id as string;
    if (verified) {
      await prisma.user.update({
        where: { id },
        data: { campusVerificationStatus: 'VERIFIED', verifiedAt: new Date() },
      });
    }
    return { token: login.body.data.token, id };
  }

  async function createListingFixture(
    title: string,
    status: 'ON_SALE' | 'DELISTED' | 'SOLD' | 'RESERVED' = 'ON_SALE',
    firstPublishedAt = new Date(),
  ): Promise<string> {
    const listing = await prisma.listing.create({
      data: {
        sellerId,
        category: 'TEXTBOOK',
        title,
        titleSearch: title.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en'),
        author: '会话测试作者',
        originalPriceCents: 6800,
        priceCents: 2800,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: '测试用书况说明，页面完整无缺页。',
        status,
        firstPublishedAt,
      },
    });
    listingIds.push(listing.id);
    return listing.id;
  }

  async function openDraft(listingId: string, token = buyerToken): Promise<request.Response> {
    return request(app.getHttpServer())
      .post(`/api/v1/listings/${listingId}/conversations`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
  }

  async function sendMessage(
    conversation: string,
    token: string,
    body: string,
    clientMessageId: string,
  ): Promise<request.Response> {
    return request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversation}/messages`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body, clientMessageId });
  }

  async function listFor(token: string, query = ''): Promise<request.Response> {
    return request(app.getHttpServer())
      .get(`/api/v1/conversations${query}`)
      .set('Authorization', `Bearer ${token}`);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const seller = await createStudent(sellerOpenid);
    sellerToken = seller.token;
    sellerId = seller.id;
    const buyer = await createStudent(buyerOpenid);
    buyerToken = buyer.token;
    buyerId = buyer.id;
    const other = await createStudent(otherOpenid);
    otherToken = other.token;
    const queryBuyer = await createStudent(queryBuyerOpenid);
    queryBuyerToken = queryBuyer.token;
    queryBuyerId = queryBuyer.id;

    listingA = await createListingFixture('会话测试主书目');
    listingB = await createListingFixture('已下架的会话测试书', 'DELISTED');
    listingC = await createListingFixture('第二个会话测试书目');
  });

  afterAll(async () => {
    const conversations = await prisma.conversation.findMany({
      where: { listingId: { in: listingIds } },
      select: { id: true },
    });
    const conversationIds = conversations.map((item) => item.id);
    if (conversationIds.length) {
      await prisma.conversationEntry.deleteMany({ where: { conversationId: { in: conversationIds } } });
      await prisma.conversationParticipant.deleteMany({ where: { conversationId: { in: conversationIds } } });
      await prisma.conversation.deleteMany({ where: { id: { in: conversationIds } } });
    }
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    const users = await prisma.user.findMany({ where: { openid: { in: testOpenids } } });
    const userIds = users.map((user) => user.id);
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  it('lets only a buyer get-or-create one draft whose empty conversation stays hidden', async () => {
    const unverified = await createStudent(unverifiedOpenid, false);
    const denied = await openDraft(listingA, unverified.token);
    expect(denied.status).toBe(403);
    expect(denied.body.error).toMatchObject({ code: 'VERIFICATION_REQUIRED' });

    const first = await openDraft(listingA);
    expect(first.status).toBe(200);
    conversationId = first.body.data.id;
    expect(first.body.data).toMatchObject({
      listingId: listingA,
      buyerId,
      sellerId,
      isDraft: true,
      lastEntryId: null,
      lastEntryAt: null,
      lastEntryKind: null,
      lastEntryPreview: null,
      unreadCount: 0,
      listing: {
        id: listingA,
        title: '会话测试主书目',
        priceCents: 2800,
        status: 'ON_SALE',
        category: 'TEXTBOOK',
        coverPlaceholder: 'cover_textbook',
      },
      counterpart: { id: sellerId, nickname: '书巷同学', avatarKey: 'avatar_default' },
    });

    const second = await openDraft(listingA);
    expect(second.status).toBe(200);
    expect(second.body.data.id).toBe(conversationId);
    expect(await prisma.conversation.count({ where: { listingId: listingA, buyerId } })).toBe(1);
    expect(await prisma.conversationParticipant.count({ where: { conversationId } })).toBe(2);

    const buyerList = await listFor(buyerToken);
    expect(buyerList.status).toBe(200);
    expect(buyerList.body.data.items.map((item: { id: string }) => item.id)).not.toContain(conversationId);
    expect(buyerList.body.meta.totalUnread).toBe(0);
    const sellerList = await listFor(sellerToken);
    expect(sellerList.status).toBe(200);
    expect(sellerList.body.data.items.map((item: { id: string }) => item.id)).not.toContain(conversationId);

    const ownListing = await openDraft(listingA, sellerToken);
    expect(ownListing.status).toBe(403);
    expect(ownListing.body.error).toMatchObject({ code: 'CANNOT_CONTACT_OWN_LISTING' });

    const notForSale = await openDraft(listingB);
    expect(notForSale.status).toBe(409);
    expect(notForSale.body.error).toMatchObject({ code: 'LISTING_NOT_AVAILABLE' });

    const missing = await openDraft(randomUUID());
    expect(missing.status).toBe(404);
    expect(missing.body.error).toMatchObject({ code: 'LISTING_NOT_FOUND' });
  });

  it('sends trimmed text idempotently, lists formal conversations, and advances read cursors monotonically', async () => {
    const first = await sendMessage(conversationId, buyerToken, '  你好，这本书还在吗？ \n', 'buyer-msg-1');
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      kind: 'TEXT',
      actorUserId: buyerId,
      body: '你好，这本书还在吗？',
      clientMessageId: 'buyer-msg-1',
      reservationId: null,
      cardSnapshot: null,
    });
    expect(first.body.data.id).toMatch(/^\d+$/);
    const firstEntryId = first.body.data.id as string;

    const replay = await sendMessage(conversationId, buyerToken, '  你好，这本书还在吗？ \n', 'buyer-msg-1');
    expect(replay.status).toBe(201);
    expect(replay.body.data.id).toBe(firstEntryId);
    expect(await prisma.conversationEntry.count({ where: { conversationId } })).toBe(1);

    const sellerList = await listFor(sellerToken);
    expect(sellerList.status).toBe(200);
    expect(sellerList.body.meta.totalUnread).toBe(1);
    expect(sellerList.body.data.items).toHaveLength(1);
    expect(sellerList.body.data.items[0]).toMatchObject({
      id: conversationId,
      listingId: listingA,
      buyerId,
      sellerId,
      isDraft: false,
      lastEntryId: firstEntryId,
      lastEntryKind: 'TEXT',
      lastEntryPreview: '你好，这本书还在吗？',
      unreadCount: 1,
      listing: { title: '会话测试主书目', status: 'ON_SALE' },
      counterpart: { id: buyerId, nickname: '书巷同学', avatarKey: 'avatar_default' },
    });
    expect(sellerList.body.data.items[0].lastEntryAt).toEqual(expect.any(String));
    expect(sellerList.body.data.nextCursor).toBeNull();

    const buyerList = await listFor(buyerToken);
    expect(buyerList.body.meta.totalUnread).toBe(0);
    expect(buyerList.body.data.items[0].unreadCount).toBe(0);
    expect(buyerList.body.data.items[0].counterpart.id).toBe(sellerId);

    const forbiddenEntries = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${conversationId}/entries`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);
    expect(forbiddenEntries.body.error).toMatchObject({ code: 'CONVERSATION_NOT_FOUND' });
    const forbiddenSend = await sendMessage(conversationId, otherToken, '越权消息', 'other-1');
    expect(forbiddenSend.status).toBe(404);
    expect(forbiddenSend.body.error).toMatchObject({ code: 'CONVERSATION_NOT_FOUND' });

    const sellerEntries = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${conversationId}/entries`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(sellerEntries.body.data).toMatchObject({
      items: [expect.objectContaining({ id: firstEntryId, body: '你好，这本书还在吗？' })],
      nextAfterId: firstEntryId,
      hasMore: false,
    });
    expect(sellerEntries.body.meta.conversation).toMatchObject({
      id: conversationId,
      unreadCount: 1,
      counterpart: { id: buyerId },
    });

    const zeroRead = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/read`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ lastReadEntryId: '0' })
      .expect(200);
    expect(zeroRead.body.data).toMatchObject({ lastReadEntryId: '0', unreadCount: 1 });

    const marked = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/read`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ lastReadEntryId: firstEntryId })
      .expect(200);
    expect(marked.body.data).toMatchObject({ conversationId, lastReadEntryId: firstEntryId, unreadCount: 0 });

    const second = await sendMessage(conversationId, buyerToken, '好的，晚上七点方便吗？', 'buyer-msg-2');
    expect(second.status).toBe(201);
    const secondEntryId = second.body.data.id as string;
    expect(BigInt(secondEntryId)).toBeGreaterThan(BigInt(firstEntryId));

    const staleRead = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/read`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ lastReadEntryId: firstEntryId })
      .expect(200);
    expect(staleRead.body.data).toMatchObject({ lastReadEntryId: firstEntryId, unreadCount: 1 });

    const invalidCursor = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/read`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ lastReadEntryId: '999999999' })
      .expect(422);
    expect(invalidCursor.body.error).toMatchObject({ code: 'INVALID_READ_CURSOR' });

    const caughtUp = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/read`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ lastReadEntryId: secondEntryId })
      .expect(200);
    expect(caughtUp.body.data).toMatchObject({ lastReadEntryId: secondEntryId, unreadCount: 0 });
  });

  it('validates message input, keeps read-only history readable, and blocks banned senders only for writes', async () => {
    const blank = await sendMessage(conversationId, buyerToken, ' \n\t　', 'invalid-blank');
    expect(blank.status).toBe(400);
    expect(blank.body.error).toMatchObject({ code: 'MESSAGE_LENGTH_INVALID' });

    const tooLong = await sendMessage(conversationId, buyerToken, '书'.repeat(501), 'invalid-long');
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toMatchObject({ code: 'MESSAGE_LENGTH_INVALID' });

    const missingClientId = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ body: '缺少客户端消息 ID' })
      .expect(400);
    expect(missingClientId.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const forgedCard = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        body: '伪造预约卡片',
        clientMessageId: 'forged-card',
        kind: 'RESERVATION_CARD',
        cardSnapshot: { status: 'CONFIRMED' },
      })
      .expect(400);
    expect(forgedCard.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const maxLength = await sendMessage(conversationId, buyerToken, '书'.repeat(500), 'max-length');
    expect(maxLength.status).toBe(201);
    expect(Array.from(maxLength.body.data.body as string)).toHaveLength(500);

    const emojiClientId = '😀'.repeat(100);
    const emojiIdAccepted = await sendMessage(conversationId, buyerToken, '长客户端消息标识', emojiClientId);
    expect(emojiIdAccepted.status).toBe(201);
    expect(emojiIdAccepted.body.data.clientMessageId).toBe(emojiClientId);
    const tooLongClientId = await sendMessage(conversationId, buyerToken, '超长客户端标识', '😀'.repeat(101));
    expect(tooLongClientId.status).toBe(400);
    expect(tooLongClientId.body.error).toMatchObject({ code: 'MESSAGE_LENGTH_INVALID' });

    await prisma.listing.update({ where: { id: listingA }, data: { status: 'DELISTED' } });
    const readOnly = await sendMessage(conversationId, buyerToken, '下架后不应发送', 'after-delist');
    expect(readOnly.status).toBe(409);
    expect(readOnly.body.error).toMatchObject({ code: 'CONVERSATION_READ_ONLY' });
    const history = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${conversationId}/entries?limit=100`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(history.body.data.items.length).toBeGreaterThan(0);
    const listedWhileReadOnly = await listFor(sellerToken);
    expect(listedWhileReadOnly.status).toBe(200);
    expect(listedWhileReadOnly.body.data.items.map((item: { id: string }) => item.id)).toContain(conversationId);

    await prisma.listing.update({ where: { id: listingA }, data: { status: 'RESERVED' } });
    expect((await sendMessage(conversationId, buyerToken, '已预约状态仍可沟通', 'after-reserved')).status).toBe(201);

    await prisma.listing.update({ where: { id: listingA }, data: { status: 'SOLD' } });
    const soldBlock = await sendMessage(conversationId, buyerToken, '已售出后不应发送', 'after-sold');
    expect(soldBlock.status).toBe(409);
    expect(soldBlock.body.error).toMatchObject({ code: 'CONVERSATION_READ_ONLY' });
    await prisma.listing.update({ where: { id: listingA }, data: { status: 'ON_SALE' } });

    await prisma.user.update({ where: { id: buyerId }, data: { status: 'BANNED', bannedAt: new Date() } });
    const bannedSend = await sendMessage(conversationId, buyerToken, '封禁后不能发', 'banned-send');
    expect(bannedSend.status).toBe(403);
    expect(bannedSend.body.error).toMatchObject({ code: 'ACCOUNT_BANNED' });
    const bannedRead = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/read`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ lastReadEntryId: maxLength.body.data.id })
      .expect(403);
    expect(bannedRead.body.error).toMatchObject({ code: 'ACCOUNT_BANNED' });
    const bannedList = await listFor(buyerToken);
    expect(bannedList.status).toBe(200);
    const bannedEntries = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${conversationId}/entries`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    expect(bannedEntries.body.data.items.length).toBeGreaterThan(0);
    await prisma.user.update({ where: { id: buyerId }, data: { status: 'ACTIVE', bannedAt: null } });
  });

  it('serializes concurrent sends with the same clientMessageId into one entry and one unread increment', async () => {
    const beforeList = await listFor(sellerToken);
    const beforeUnread = beforeList.body.data.items.find(
      (item: { id: string }) => item.id === conversationId,
    ).unreadCount as number;
    const [left, right] = await Promise.all([
      sendMessage(conversationId, buyerToken, '并发重复发送测试', 'buyer-msg-concurrent'),
      sendMessage(conversationId, buyerToken, '并发重复发送测试', 'buyer-msg-concurrent'),
    ]);
    expect(left.status).toBe(201);
    expect(right.status).toBe(201);
    expect(left.body.data.id).toBe(right.body.data.id);
    expect(
      await prisma.conversationEntry.count({
        where: { conversationId, actorUserId: buyerId, clientMessageId: 'buyer-msg-concurrent' },
      }),
    ).toBe(1);
    const afterList = await listFor(sellerToken);
    const afterUnread = afterList.body.data.items.find(
      (item: { id: string }) => item.id === conversationId,
    ).unreadCount as number;
    expect(afterUnread).toBe(beforeUnread + 1);
  });

  it('does not clear received unread messages just because the recipient sends a reply', async () => {
    const listingId = await createListingFixture('回复不自动已读测试书');
    const draft = await openDraft(listingId);
    expect(draft.status).toBe(200);
    const replyConversationId = draft.body.data.id as string;
    expect((await sendMessage(replyConversationId, sellerToken, '卖家第一条消息', 'seller-unread-1')).status).toBe(201);
    expect((await sendMessage(replyConversationId, sellerToken, '卖家第二条消息', 'seller-unread-2')).status).toBe(201);
    const beforeReply = await listFor(buyerToken);
    expect(
      beforeReply.body.data.items.find((item: { id: string }) => item.id === replyConversationId).unreadCount,
    ).toBe(2);

    expect(
      (await sendMessage(replyConversationId, buyerToken, '买家先回复但未上报已读', 'buyer-reply-before-read')).status,
    ).toBe(201);
    const afterReply = await listFor(buyerToken);
    expect(
      afterReply.body.data.items.find((item: { id: string }) => item.id === replyConversationId).unreadCount,
    ).toBe(2);
  });

  it('keeps entry IDs, entry timestamps and conversation lastEntryAt monotonic for concurrent different messages', async () => {
    const listingId = await createListingFixture('并发时间戳单调测试书');
    const draft = await openDraft(listingId);
    expect(draft.status).toBe(200);
    const timestampConversationId = draft.body.data.id as string;

    const mutablePrisma = prisma as unknown as {
      $transaction: (fn: (tx: unknown) => Promise<unknown>, options?: unknown) => Promise<unknown>;
    };
    const originalTransaction = mutablePrisma.$transaction.bind(prisma);
    let transactionCall = 0;
    mutablePrisma.$transaction = (fn, options) => {
      transactionCall += 1;
      if (transactionCall === 1) {
        // The first database transaction starts first, but lets the second request acquire locks and commit first.
        return originalTransaction(async (tx) => {
          const rawTx = tx as { $queryRaw: (query: TemplateStringsArray) => Promise<unknown> };
          await rawTx.$queryRaw`SELECT 1`;
          await new Promise((resolve) => setTimeout(resolve, 150));
          return fn(tx);
        }, options);
      }
      return originalTransaction(fn, options);
    };
    let delayed: request.Response;
    let fast: request.Response;
    try {
      const firstRequest = sendMessage(timestampConversationId, buyerToken, '延迟落库的第一条', 'timestamp-delayed');
      await new Promise((resolve) => setTimeout(resolve, 30));
      const secondRequest = sendMessage(timestampConversationId, buyerToken, '先落库的第二条', 'timestamp-fast');
      [delayed, fast] = await Promise.all([firstRequest, secondRequest]);
    } finally {
      mutablePrisma.$transaction = originalTransaction;
    }
    expect(delayed.status).toBe(201);
    expect(fast.status).toBe(201);
    const entries = await prisma.conversationEntry.findMany({
      where: {
        conversationId: timestampConversationId,
        clientMessageId: { in: ['timestamp-delayed', 'timestamp-fast'] },
      },
      orderBy: { id: 'asc' },
    });
    expect(entries).toHaveLength(2);
    expect(entries[1].id).toBeGreaterThan(entries[0].id);
    expect(entries[1].createdAt.getTime()).toBeGreaterThan(entries[0].createdAt.getTime());
    const stored = await prisma.conversation.findUniqueOrThrow({ where: { id: timestampConversationId } });
    expect(stored.lastEntryId).toBe(entries[1].id);
    expect(stored.lastEntryAt?.getTime()).toBe(entries[1].createdAt.getTime());
  });

  it('returns server-generated reservation card snapshots as read-only entries and counts them for the seller only', async () => {
    const beforeSeller = await listFor(sellerToken);
    const sellerUnreadBefore = beforeSeller.body.data.items.find(
      (item: { id: string }) => item.id === conversationId,
    ).unreadCount as number;
    const beforeBuyer = await listFor(buyerToken);
    const buyerUnreadBefore = beforeBuyer.body.data.items.find(
      (item: { id: string }) => item.id === conversationId,
    ).unreadCount as number;

    const reservationId = randomUUID();
    const snapshot = {
      slotStart: '2026-12-24T11:00:00.000Z',
      slotEnd: '2026-12-24T11:30:00.000Z',
      locationName: '图书馆门口',
      note: '当面验书',
      status: 'PENDING_CONFIRMATION',
    };
    const card = await prisma.conversationEntry.create({
      data: {
        conversationId,
        kind: 'RESERVATION_CARD',
        actorUserId: buyerId,
        reservationId,
        cardSnapshot: snapshot,
      },
    });
    await prisma.conversation.update({
      where: { id: conversationId },
      data: {
        lastEntryId: card.id,
        lastEntryAt: card.createdAt,
        lastEntryKind: 'RESERVATION_CARD',
        lastEntryPreview: '预约卡片 · 图书馆门口',
      },
    });

    const entries = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${conversationId}/entries?limit=100`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    const cardView = entries.body.data.items.find((item: { id: string }) => item.id === card.id.toString());
    expect(cardView).toMatchObject({
      id: card.id.toString(),
      kind: 'RESERVATION_CARD',
      actorUserId: buyerId,
      body: null,
      clientMessageId: null,
      reservationId,
      cardSnapshot: snapshot,
    });
    expect(cardView.createdAt).toEqual(expect.any(String));

    const sellerAfter = await listFor(sellerToken);
    const sellerItem = sellerAfter.body.data.items.find((item: { id: string }) => item.id === conversationId);
    expect(sellerItem).toMatchObject({ lastEntryKind: 'RESERVATION_CARD', lastEntryPreview: '预约卡片 · 图书馆门口' });
    expect(sellerItem.unreadCount).toBe(sellerUnreadBefore + 1);
    const buyerAfter = await listFor(buyerToken);
    const buyerItem = buyerAfter.body.data.items.find((item: { id: string }) => item.id === conversationId);
    expect(buyerItem.unreadCount).toBe(buyerUnreadBefore);
  });

  it('supports incremental entry polling with afterId and deterministic ascending pagination', async () => {
    const draft = await openDraft(listingC, otherToken);
    expect(draft.status).toBe(200);
    const otherConversationId = draft.body.data.id as string;
    const entryIds: string[] = [];
    for (let index = 1; index <= 5; index += 1) {
      const sent = await sendMessage(
        otherConversationId,
        otherToken,
        `轮询分页消息 ${index}`,
        `poll-msg-${index}`,
      );
      expect(sent.status).toBe(201);
      entryIds.push(sent.body.data.id);
    }

    const pageOne = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${otherConversationId}/entries?afterId=0&limit=2`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(pageOne.body.data.items.map((item: { id: string }) => item.id)).toEqual(entryIds.slice(0, 2));
    expect(pageOne.body.data.nextAfterId).toBe(entryIds[1]);
    expect(pageOne.body.data.hasMore).toBe(true);

    const pageTwo = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${otherConversationId}/entries?afterId=${entryIds[1]}&limit=2`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(pageTwo.body.data.items.map((item: { id: string }) => item.id)).toEqual(entryIds.slice(2, 4));
    expect(pageTwo.body.data.nextAfterId).toBe(entryIds[3]);
    expect(pageTwo.body.data.hasMore).toBe(true);

    const pageThree = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${otherConversationId}/entries?afterId=${entryIds[3]}&limit=2`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(pageThree.body.data.items.map((item: { id: string }) => item.id)).toEqual(entryIds.slice(4));
    expect(pageThree.body.data.nextAfterId).toBe(entryIds[4]);
    expect(pageThree.body.data.hasMore).toBe(false);

    const emptyPoll = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${otherConversationId}/entries?afterId=${entryIds[4]}&limit=2`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(emptyPoll.body.data).toMatchObject({ items: [], nextAfterId: null, hasMore: false });

    const badCursor = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${otherConversationId}/entries?afterId=abc`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(400);
    expect(badCursor.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const futureButValidBigint = '1000000000000000000';
    const largeAfterId = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${otherConversationId}/entries?afterId=${futureButValidBigint}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(largeAfterId.body.data).toMatchObject({ items: [], nextAfterId: null, hasMore: false });
    const largeReadCursor = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${otherConversationId}/read`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ lastReadEntryId: futureButValidBigint })
      .expect(422);
    expect(largeReadCursor.body.error).toMatchObject({ code: 'INVALID_READ_CURSOR' });
  });

  it('uses exactly two aggregate SQL statements for total unread and each conversation page (T-14)', async () => {
    const base = Date.parse('2026-12-23T01:00:00.000Z');
    const fixtures: Array<{ conversationId: string; listingId: string }> = [];
    for (let index = 0; index < 23; index += 1) {
      const listingId = await createListingFixture(`聚合查询测试书 ${index}`, 'ON_SALE', new Date(base - index * 60000));
      const conversation = await prisma.conversation.create({
        data: {
          listingId,
          buyerId: queryBuyerId,
          sellerId,
          participants: {
            create: [
              { userId: queryBuyerId, role: 'BUYER' },
              { userId: sellerId, role: 'SELLER' },
            ],
          },
        },
      });
      const entry = await prisma.conversationEntry.create({
        data: {
          conversationId: conversation.id,
          kind: 'TEXT',
          actorUserId: sellerId,
          body: `聚合消息 ${index}`,
          clientMessageId: `aggregate-${suffix}-${index}`,
        },
      });
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: {
          lastEntryId: entry.id,
          lastEntryAt: new Date(base + index * 60000),
          lastEntryKind: 'TEXT',
          lastEntryPreview: `聚合消息 ${index}`,
        },
      });
      fixtures.push({ conversationId: conversation.id, listingId });
    }

    const captured: string[] = [];
    const listener = (event: { query: string }) => captured.push(event.query);
    (prisma as unknown as { $on: (event: string, cb: (event: { query: string }) => void) => void }).$on(
      'query',
      listener,
    );
    try {
      captured.length = 0;
      const small = await listFor(queryBuyerToken, '?limit=5');
      expect(small.status).toBe(200);
      expect(small.body.data.items).toHaveLength(5);
      expect(small.body.meta.totalUnread).toBe(23);
      expect(small.body.data.items.every((item: { unreadCount: number }) => item.unreadCount === 1)).toBe(true);
      expect(small.body.data.items[0]).toMatchObject({
        id: fixtures[22].conversationId,
        lastEntryPreview: '聚合消息 22',
        unreadCount: 1,
      });
      expect(small.body.data.items.every((item: { counterpart: { id: string } }) => item.counterpart.id === sellerId)).toBe(true);
      const smallConversationQueries = captured.filter((sql) => /conversation_(participants|entries)/.test(sql)).length;

      captured.length = 0;
      const large = await listFor(queryBuyerToken, '?limit=20');
      expect(large.status).toBe(200);
      expect(large.body.data.items).toHaveLength(20);
      expect(large.body.meta.totalUnread).toBe(23);
      const largeConversationQueries = captured.filter((sql) => /conversation_(participants|entries)/.test(sql)).length;

      expect(smallConversationQueries).toBe(2);
      expect(largeConversationQueries).toBe(2);
      expect(largeConversationQueries).toBe(smallConversationQueries);
    } finally {
      (prisma as unknown as { $off?: (event: string, cb: (event: { query: string }) => void) => void }).$off?.(
        'query',
        listener,
      );
    }
  });
});
