import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { CONTENT_SECURITY_PROVIDER } from '../src/integrations/content-security/content-security.port';
import { PrismaService } from '../src/prisma/prisma.service';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('M3 message idempotency versus read-only races (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const sellerOpenid = `fake:jest-m3-race-seller-${suffix}`;
  const buyerOpenid = `fake:jest-m3-race-buyer-${suffix}`;
  const listingIds: string[] = [];
  let sellerToken = '';
  let sellerId = '';
  let buyerToken = '';
  let behavior: () => Promise<void> = async () => undefined;

  async function createStudent(openid: string): Promise<{ token: string; id: string }> {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: openid.replace(/^fake:/, '') })
      .expect(200);
    const id = login.body.data.user.id as string;
    await prisma.user.update({
      where: { id },
      data: { campusVerificationStatus: 'VERIFIED', verifiedAt: new Date() },
    });
    return { token: login.body.data.token, id };
  }

  async function createListingAndConversation(title: string): Promise<{ listingId: string; conversationId: string }> {
    const listing = await prisma.listing.create({
      data: {
        sellerId,
        category: 'TEXTBOOK',
        title,
        titleSearch: title.toLocaleLowerCase('en'),
        author: '幂等竞态测试作者',
        originalPriceCents: 6800,
        priceCents: 2800,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: '幂等竞态测试用书况说明，正文完整无缺页。',
      },
    });
    listingIds.push(listing.id);
    const draft = await request(app.getHttpServer())
      .post(`/api/v1/listings/${listing.id}/conversations`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({})
      .expect(200);
    return { listingId: listing.id, conversationId: draft.body.data.id };
  }

  function send(conversationId: string, body: string, clientMessageId: string): request.Test {
    return request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversationId}/messages`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({ body, clientMessageId });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CONTENT_SECURITY_PROVIDER)
      .useValue({
        checkText: () => behavior(),
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const seller = await createStudent(sellerOpenid);
    sellerToken = seller.token;
    sellerId = seller.id;
    const buyer = await createStudent(buyerOpenid);
    buyerToken = buyer.token;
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
    const users = await prisma.user.findMany({ where: { openid: { in: [sellerOpenid, buyerOpenid] } } });
    const userIds = users.map((item) => item.id);
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  it('replays the committed entry when a successful concurrent attempt finishes after the listing is delisted', async () => {
    const { listingId, conversationId } = await createListingAndConversation('幂等竞态：成功响应迟到');
    const clientMessageId = randomUUID();
    const body = '同一条消息成功响应迟到时仍应重放首次结果。';
    const entered = deferred();
    const gate = deferred();
    behavior = async () => {
      entered.resolve();
      await gate.promise;
    };
    let slow: request.Response | undefined;
    try {
      const slowPromise = send(conversationId, body, clientMessageId).then((response) => {
        slow = response;
        return response;
      });
      await entered.promise;
      behavior = async () => undefined;
      const first = await send(conversationId, body, clientMessageId).expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/listings/${listingId}/delist`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({})
        .expect(200);
      gate.resolve();
      const replay = await slowPromise;
      expect(replay.status).toBe(201);
      expect(replay.body.data.id).toBe(first.body.data.id);
      expect(await prisma.conversationEntry.count({ where: { conversationId } })).toBe(1);
    } finally {
      gate.resolve();
      if (!slow && app) {
        // Let any in-flight request settle before cleanup.
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
  });

  it('replays the committed entry when content safety fails after the listing becomes read-only', async () => {
    const { listingId, conversationId } = await createListingAndConversation('幂等竞态：内容检测失败迟到');
    const clientMessageId = randomUUID();
    const body = '内容检测失败的并发尝试也应先返回首次成功结果。';
    const entered = deferred();
    const gate = deferred();
    behavior = async () => {
      entered.resolve();
      await gate.promise;
      throw new Error('simulated content security outage');
    };
    let slow: request.Response | undefined;
    try {
      const slowPromise = send(conversationId, body, clientMessageId).then((response) => {
        slow = response;
        return response;
      });
      await entered.promise;
      behavior = async () => undefined;
      const first = await send(conversationId, body, clientMessageId).expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/listings/${listingId}/delist`)
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({})
        .expect(200);
      gate.resolve();
      const replay = await slowPromise;
      expect(replay.status).toBe(201);
      expect(replay.body.data.id).toBe(first.body.data.id);
      expect(await prisma.conversationEntry.count({ where: { conversationId } })).toBe(1);
    } finally {
      gate.resolve();
      if (!slow && app) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
  }, 15000);
});
