import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { CONTENT_SECURITY_PROVIDER } from '../src/integrations/content-security/content-security.port';
import { PrismaService } from '../src/prisma/prisma.service';

const PROVIDER_DELAY_MS = 5_500;

describe('M4A reservation creation with a single DB connection and a slow content provider (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let previousDatabaseUrl: string | undefined;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const sellerCode = `jest-m4-slow-seller-${suffix}`;
  const buyerCode = `jest-m4-slow-buyer-${suffix}`;
  const listingIds: string[] = [];
  let sellerId = '';
  let buyerId = '';
  let sellerToken = '';
  let buyerToken = '';
  let locationId = '';

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    const url = new URL(previousDatabaseUrl!);
    url.searchParams.set('connection_limit', '1');
    process.env.DATABASE_URL = url.toString();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CONTENT_SECURITY_PROVIDER)
      .useValue({
        checkText: async () => {
          await new Promise((resolve) => setTimeout(resolve, PROVIDER_DELAY_MS));
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const seller = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: sellerCode })
      .expect(200);
    sellerId = seller.body.data.user.id;
    sellerToken = seller.body.data.token;
    const buyer = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: buyerCode })
      .expect(200);
    buyerId = buyer.body.data.user.id;
    buyerToken = buyer.body.data.token;
    await prisma.user.updateMany({
      where: { id: { in: [sellerId, buyerId] } },
      data: { campusVerificationStatus: 'VERIFIED', verifiedAt: new Date() },
    });
    // Fresh CI databases run migrations only (no seed), so create an isolated enabled location fixture.
    const location = await prisma.location.create({
      data: { name: `M4A慢检测地点 ${suffix}`, enabled: true, sortOrder: 9999 },
      select: { id: true },
    });
    locationId = location.id;
    const listing = await prisma.listing.create({
      data: {
        sellerId,
        category: 'TEXTBOOK',
        title: `M4A慢检测联调 ${suffix}`,
        titleSearch: `m4a慢检测联调 ${suffix}`.toLowerCase(),
        author: '超时测试作者',
        originalPriceCents: 5200,
        priceCents: 2600,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: '慢内容检测与单连接回归测试用书，页面完整。',
      },
      select: { id: true },
    });
    listingIds.push(listing.id);
  });

  afterAll(async () => {
    const reservations = await prisma.reservation.findMany({
      where: { listingId: { in: listingIds } },
      select: { id: true },
    });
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
    if (reservations.length) {
      await prisma.reservation.deleteMany({ where: { id: { in: reservations.map((item) => item.id) } } });
    }
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    await prisma.idempotencyRecord.deleteMany({ where: { userId: { in: [buyerId, sellerId] } } });
    await prisma.auditLog.deleteMany({ where: { targetType: 'RESERVATION', targetId: { in: reservations.map((item) => item.id) } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: [buyerId, sellerId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [buyerId, sellerId] } } });
    await prisma.location.deleteMany({ where: { id: locationId } });
    await app.close();
    process.env.DATABASE_URL = previousDatabaseUrl;
  });

  it('completes the transaction without holding a DB connection during the 5.5s provider call and replays concurrent same-key retries', async () => {
    const config = await request(app.getHttpServer())
      .get('/api/v1/config/booking')
      .set('Authorization', `Bearer ${buyerToken}`)
      .expect(200);
    const slot = config.body.data.slots[0] as { start: string; end: string };
    const listingId = listingIds[0];
    const key = randomUUID();
    const payload = { slotStart: slot.start, locationId, note: '慢内容检测下仍应成功且只落一笔。' };
    const send = () =>
      request(app.getHttpServer())
        .post(`/api/v1/listings/${listingId}/reservations`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .set('Idempotency-Key', key)
        .send(payload);

    const startedAt = Date.now();
    const [first, second] = await Promise.all([send(), send()]);
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(first.body.data.reservation.id).toBe(second.body.data.reservation.id);
    expect(first.body.data.cardEntryId).toBe(second.body.data.cardEntryId);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(PROVIDER_DELAY_MS);
    expect(await prisma.reservation.count({ where: { listingId } })).toBe(1);
    expect(await prisma.conversationEntry.count({ where: { reservationId: first.body.data.reservation.id } })).toBe(1);

    // The listing is now RESERVATION_PENDING; seller accept still works with the single-connection pool.
    const accepted = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.body.data.reservation.id}/accept`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({});
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.status).toBe('CONFIRMED');
  }, 20_000);
});
