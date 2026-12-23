import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ListingStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { CONTENT_SECURITY_PROVIDER } from '../src/integrations/content-security/content-security.port';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  addCalendarDays,
  localDateString,
  zonedDateTimeToUtc,
  zonedParts,
} from '../src/reservations/booking-time';
import { ReservationsService } from '../src/reservations/reservations.service';

jest.setTimeout(60_000);

const DEFAULT_BOOKING = {
  bookingDays: 7,
  slotMinutes: 30,
  dayStart: '08:00',
  dayEnd: '22:00',
  pendingTtlHours: 24,
};

describe('M4A reservations (real PostgreSQL e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reservations: ReservationsService;
  let failContent = false;
  const contentProvider = {
    checkText: jest.fn(async () => {
      if (failContent) {
        throw new Error('injected content provider outage');
      }
    }),
  };
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const userIds: string[] = [];
  const openids: string[] = [];
  const listingIds: string[] = [];
  const locationIds: string[] = [];
  let originalBooking: { value: Prisma.JsonValue } | null = null;
  let enabledLocationId = '';
  let disabledLocationId = '';
  let seller: { id: string; token: string };
  let buyerA: { id: string; token: string };
  let buyerB: { id: string; token: string };
  let buyerC: { id: string; token: string };
  let outsider: { id: string; token: string };

  async function createStudent(prefix: string, verified = true): Promise<{ id: string; token: string }> {
    const code = `m4a-${prefix}-${suffix}`;
    const openid = `fake:${code}`;
    openids.push(openid);
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code })
      .expect(200);
    const id = login.body.data.user.id as string;
    userIds.push(id);
    if (verified) {
      await prisma.user.update({
        where: { id },
        data: { campusVerificationStatus: 'VERIFIED', verifiedAt: new Date() },
      });
    }
    return { id, token: login.body.data.token };
  }

  async function setBooking(settings: Record<string, unknown> = DEFAULT_BOOKING): Promise<void> {
    await prisma.systemSetting.upsert({
      where: { key: 'booking' },
      create: { key: 'booking', value: settings as Prisma.InputJsonValue },
      update: { value: settings as Prisma.InputJsonValue },
    });
  }

  async function createLocation(label: string, enabled = true): Promise<string> {
    const location = await prisma.location.create({
      data: { name: `M4A-${label}-${suffix}`, enabled, sortOrder: 950 },
    });
    locationIds.push(location.id);
    return location.id;
  }

  async function createListing(
    title: string,
    ownerId = seller.id,
    status: ListingStatus = 'ON_SALE',
  ): Promise<string> {
    const listing = await prisma.listing.create({
      data: {
        sellerId: ownerId,
        category: 'TEXTBOOK',
        title: `${title} ${suffix}`,
        titleSearch: `${title} ${suffix}`.toLocaleLowerCase('en'),
        author: 'M4A测试作者',
        originalPriceCents: 6800,
        priceCents: 2800,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: 'M4A 预约测试用书况说明，页面完整无缺页。',
        status,
      },
    });
    listingIds.push(listing.id);
    return listing.id;
  }

  async function slots(): Promise<Array<{ start: string; end: string }>> {
    const response = await request(app.getHttpServer())
      .get('/api/v1/config/booking')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    return response.body.data.slots;
  }

  async function pickSlot(minLeadMinutes = 60, last = false): Promise<{ start: string; end: string }> {
    const threshold = Date.now() + minLeadMinutes * 60_000;
    const eligible = (await slots()).filter((slot) => Date.parse(slot.start) > threshold);
    if (!eligible.length) {
      throw new Error('No eligible test slot');
    }
    return last ? eligible[eligible.length - 1] : eligible[0];
  }

  function postReservation(
    listingId: string,
    token: string,
    body: Record<string, unknown>,
    key: string | null = randomUUID(),
  ): request.Test {
    const req = request(app.getHttpServer())
      .post(`/api/v1/listings/${listingId}/reservations`)
      .set('Authorization', `Bearer ${token}`);
    if (key !== null) {
      req.set('Idempotency-Key', key);
    }
    return req.send(body);
  }

  async function createReservation(
    listingId: string,
    buyer = buyerA,
    options: { slotStart?: string; locationId?: string; note?: string; key?: string } = {},
  ): Promise<{ response: request.Response; reservationId: string; key: string }> {
    const slot = options.slotStart ?? (await pickSlot()).start;
    const key = options.key ?? randomUUID();
    const response = await postReservation(
      listingId,
      buyer.token,
      { slotStart: slot, locationId: options.locationId ?? enabledLocationId, note: options.note ?? '' },
      key,
    );
    return { response, reservationId: response.body.data?.reservation?.id, key };
  }

  async function expectedReservation(reservationId: string) {
    return prisma.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: { listing: true },
    });
  }

  async function dropCardFailureTrigger(): Promise<void> {
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS m4a_fail_card_trigger ON conversation_entries');
    await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS m4a_fail_card_insert()');
  }

  async function dropExpiryFailureTrigger(): Promise<void> {
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS m4a_fail_expiry_trigger ON reservations');
    await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS m4a_fail_expiry_update()');
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CONTENT_SECURITY_PROVIDER)
      .useValue(contentProvider)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    reservations = app.get(ReservationsService);
    originalBooking = await prisma.systemSetting.findUnique({
      where: { key: 'booking' },
      select: { value: true },
    });
    await setBooking();
    await dropCardFailureTrigger();
    await dropExpiryFailureTrigger();
    seller = await createStudent('seller');
    buyerA = await createStudent('buyer-a');
    buyerB = await createStudent('buyer-b');
    buyerC = await createStudent('buyer-c');
    outsider = await createStudent('outsider');
    enabledLocationId = await createLocation('enabled', true);
    disabledLocationId = await createLocation('disabled', false);
  });

  afterAll(async () => {
    await dropCardFailureTrigger();
    await dropExpiryFailureTrigger();
    const reservationRows = await prisma.reservation.findMany({
      where: { listingId: { in: listingIds } },
      select: { id: true },
    });
    const reservationIds = reservationRows.map((row) => row.id);
    if (reservationIds.length) {
      await prisma.auditLog.deleteMany({
        where: { targetType: 'RESERVATION', targetId: { in: reservationIds } },
      });
    }
    const conversations = await prisma.conversation.findMany({
      where: { listingId: { in: listingIds } },
      select: { id: true },
    });
    const conversationIds = conversations.map((row) => row.id);
    if (conversationIds.length) {
      await prisma.conversationEntry.deleteMany({ where: { conversationId: { in: conversationIds } } });
      await prisma.conversationParticipant.deleteMany({ where: { conversationId: { in: conversationIds } } });
      await prisma.conversation.deleteMany({ where: { id: { in: conversationIds } } });
    }
    await prisma.reservation.deleteMany({ where: { listingId: { in: listingIds } } });
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    await prisma.idempotencyRecord.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.location.deleteMany({ where: { id: { in: locationIds } } });
    if (originalBooking) {
      await prisma.systemSetting.update({
        where: { key: 'booking' },
        data: { value: originalBooking.value as Prisma.InputJsonValue },
      });
    } else {
      await prisma.systemSetting.deleteMany({ where: { key: 'booking' } });
    }
    await app.close();
  });

  it('A2/T-13 exposes server slots and rejects invalid grids, past/out-of-window slots, disabled locations and extra fields', async () => {
    const listingId = await createListing('T13 校验');
    const config = await request(app.getHttpServer())
      .get('/api/v1/config/booking')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    expect(config.body.data).toMatchObject({
      ...DEFAULT_BOOKING,
      timezone: 'Asia/Shanghai',
    });
    expect(typeof config.body.data.generatedAt).toBe('string');
    const available = config.body.data.slots as Array<{ start: string; end: string }>;
    expect(available.length).toBeGreaterThan(0);
    expect(available.every((slot) => Date.parse(slot.end) - Date.parse(slot.start) === 1_800_000)).toBe(true);
    expect(available.every((slot) => Date.parse(slot.start) > Date.parse(config.body.data.generatedAt))).toBe(true);
    expect(available.every((slot, index) => index === 0 || Date.parse(available[index - 1].end) <= Date.parse(slot.start))).toBe(true);
    const lastEnd = zonedParts(new Date(available[available.length - 1].end), 'Asia/Shanghai');
    expect(lastEnd.hour * 60 + lastEnd.minute).toBe(22 * 60);
    const validStart = available.find((slot) => Date.parse(slot.start) > Date.now() + 3_600_000)!.start;

    const locations = await request(app.getHttpServer())
      .get('/api/v1/locations')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    const names = locations.body.data.items.map((item: { id: string }) => item.id);
    expect(names).toContain(enabledLocationId);
    expect(names).not.toContain(disabledLocationId);

    const noKey = await postReservation(listingId, buyerA.token, { slotStart: validStart, locationId: enabledLocationId }, null);
    expect(noKey.status).toBe(400);
    expect(noKey.body.error).toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' });
    const badKey = await postReservation(listingId, buyerA.token, { slotStart: validStart, locationId: enabledLocationId }, 'not-uuid');
    expect(badKey.status).toBe(400);
    expect(badKey.body.error).toMatchObject({ code: 'INVALID_IDEMPOTENCY_KEY' });

    const extraField = await postReservation(listingId, buyerA.token, {
      slotStart: validStart,
      slotEnd: new Date(Date.parse(validStart) + 3_600_000).toISOString(),
      locationId: enabledLocationId,
    });
    expect(extraField.status).toBe(400);
    expect(extraField.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const disabled = await postReservation(listingId, buyerA.token, { slotStart: validStart, locationId: disabledLocationId });
    expect(disabled.status).toBe(422);
    expect(disabled.body.error).toMatchObject({ code: 'LOCATION_NOT_AVAILABLE' });

    const unaligned = await postReservation(listingId, buyerA.token, {
      slotStart: new Date(Date.parse(validStart) + 7 * 60_000).toISOString(),
      locationId: enabledLocationId,
    });
    expect(unaligned.status).toBe(422);
    expect(unaligned.body.error).toMatchObject({ code: 'SLOT_NOT_BOOKABLE' });

    const past = await postReservation(listingId, buyerA.token, {
      slotStart: new Date(Date.now() - 3_600_000).toISOString(),
      locationId: enabledLocationId,
    });
    expect(past.status).toBe(422);
    expect(past.body.error).toMatchObject({ code: 'SLOT_NOT_BOOKABLE' });

    const beyondDate = addCalendarDays(localDateString(new Date(), 'Asia/Shanghai'), DEFAULT_BOOKING.bookingDays);
    const beyond = await postReservation(listingId, buyerA.token, {
      slotStart: zonedDateTimeToUtc(beyondDate, '08:00').toISOString(),
      locationId: enabledLocationId,
    });
    expect(beyond.status).toBe(422);
    expect(beyond.body.error).toMatchObject({ code: 'SLOT_NOT_BOOKABLE' });

    const own = await postReservation(listingId, seller.token, { slotStart: validStart, locationId: enabledLocationId });
    expect(own.status).toBe(422);
    expect(own.body.error).toMatchObject({ code: 'CANNOT_RESERVE_OWN_LISTING' });

    expect(await prisma.reservation.count({ where: { listingId } })).toBe(0);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('ON_SALE');
  });

  it('A3/T-03 direct reservation creates one reservation, pending listing, unique conversation and one unread card atomically', async () => {
    const listingId = await createListing('T03 直接预约');
    const soon = await pickSlot();
    const key = randomUUID();
    const response = await postReservation(
      listingId,
      buyerA.token,
      { slotStart: soon.start, locationId: enabledLocationId, note: '  请带上上册  ' },
      key,
    );
    expect(response.status).toBe(201);
    const view = response.body.data.reservation;
    const reservationId = view.id as string;
    expect(view).toMatchObject({
      listingId,
      buyerId: buyerA.id,
      sellerId: seller.id,
      status: 'PENDING_CONFIRMATION',
      slotStart: soon.start,
      slotEnd: soon.end,
      locationId: enabledLocationId,
      note: '请带上上册',
      respondedAt: null,
      completedAt: null,
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
      rejectReason: null,
      isOverdue: false,
      conversationId: response.body.data.conversationId,
      canEnterConversation: true,
      actions: { canAccept: false, canReject: false, canCancel: true, canComplete: false },
    });
    expect(view.confirmationDeadline).toBe(soon.start);
    const stored = await expectedReservation(reservationId);
    expect(stored.status).toBe('PENDING_CONFIRMATION');
    expect(stored.slotEnd.toISOString()).toBe(soon.end);
    expect(stored.createdAt.getTime()).toBeLessThanOrEqual(Date.parse(view.createdAt));
    expect(stored.listing.status).toBe('RESERVATION_PENDING');

    const conversations = await prisma.conversation.findMany({
      where: { listingId },
      include: { participants: true, entries: true },
    });
    expect(conversations).toHaveLength(1);
    const conversation = conversations[0];
    expect(conversation.id).toBe(response.body.data.conversationId);
    expect(conversation.participants).toHaveLength(2);
    expect(conversation.entries).toHaveLength(1);
    const card = conversation.entries[0];
    expect(card.id.toString()).toBe(response.body.data.cardEntryId);
    expect(card).toMatchObject({
      kind: 'RESERVATION_CARD',
      actorUserId: buyerA.id,
      reservationId,
      body: null,
      clientMessageId: null,
      cardSnapshot: {
        slotStart: soon.start,
        slotEnd: soon.end,
        locationName: expect.stringContaining('M4A-enabled'),
        note: '请带上上册',
        status: 'PENDING_CONFIRMATION',
      },
    });
    expect(conversation.lastEntryId).toBe(card.id);
    expect(conversation.lastEntryKind).toBe('RESERVATION_CARD');
    expect(conversation.lastEntryPreview).toContain('预约卡片');
    expect(conversation.lastEntryPreview).toContain('M4A-enabled');

    const sellerInbox = await request(app.getHttpServer())
      .get('/api/v1/conversations?limit=20')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    const sellerItem = sellerInbox.body.data.items.find((item: { id: string }) => item.id === conversation.id);
    expect(sellerItem.unreadCount).toBe(1);
    expect(sellerInbox.body.meta.totalUnread).toBe(1);
    const buyerInbox = await request(app.getHttpServer())
      .get('/api/v1/conversations?limit=20')
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    expect(buyerInbox.body.data.items.find((item: { id: string }) => item.id === conversation.id).unreadCount).toBe(0);

    const sellerDetail = await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(sellerDetail.body.data).toMatchObject({
      status: 'PENDING_CONFIRMATION',
      counterpart: { id: buyerA.id },
      actions: { canAccept: true, canReject: true, canCancel: false, canComplete: false },
    });
    const sellerList = await request(app.getHttpServer())
      .get('/api/v1/me/reservations?role=seller')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(sellerList.body.meta).toEqual({ role: 'seller', pendingCount: 1 });
    expect(sellerList.body.data.items[0].id).toBe(reservationId);

    const publicList = await request(app.getHttpServer())
      .get('/api/v1/listings?limit=50')
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    expect(publicList.body.data.items.map((item: { id: string }) => item.id)).not.toContain(listingId);
    const search = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'T03 直接预约' })
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    expect(search.body.data.items.map((item: { id: string }) => item.id)).not.toContain(listingId);
    const publicDetail = await request(app.getHttpServer())
      .get(`/api/v1/listings/${listingId}`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    expect(publicDetail.body.data.status).toBe('RESERVATION_PENDING');

    const sellerMessage = await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversation.id}/messages`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ body: '在的，可以按约定时间见。', clientMessageId: randomUUID() })
      .expect(201);
    expect(sellerMessage.body.data.kind).toBe('TEXT');
    await request(app.getHttpServer())
      .post(`/api/v1/conversations/${conversation.id}/messages`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({ body: '好的，谢谢。', clientMessageId: randomUUID() })
      .expect(201);
    const entries = await request(app.getHttpServer())
      .get(`/api/v1/conversations/${conversation.id}/entries?limit=100`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    expect(entries.body.data.items.map((entry: { kind: string }) => entry.kind)).toEqual([
      'RESERVATION_CARD',
      'TEXT',
      'TEXT',
    ]);
    expect(entries.body.data.items[0].cardSnapshot.status).toBe('PENDING_CONFIRMATION');
  });

  it('A3/T-03 rollback: content safety outage and a database failure at card insert leave no partial writes', async () => {
    const listing1 = await createListing('T03 内容回滚');
    const slot1 = await pickSlot();
    const key1 = randomUUID();
    failContent = true;
    const failed = await postReservation(
      listing1,
      buyerA.token,
      { slotStart: slot1.start, locationId: enabledLocationId, note: '内容检测故障' },
      key1,
    );
    failContent = false;
    expect(failed.status).toBe(503);
    expect(failed.body.error).toMatchObject({ code: 'CONTENT_SECURITY_UNAVAILABLE' });
    expect(await prisma.reservation.count({ where: { listingId: listing1 } })).toBe(0);
    expect(await prisma.conversation.count({ where: { listingId: listing1 } })).toBe(0);
    expect(await prisma.idempotencyRecord.count({ where: { key: key1, scope: 'reservation.create' } })).toBe(0);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing1 } })).status).toBe('ON_SALE');
    const retry = await postReservation(
      listing1,
      buyerA.token,
      { slotStart: slot1.start, locationId: enabledLocationId, note: '内容检测恢复后' },
      key1,
    );
    expect(retry.status).toBe(201);

    const listing2 = await createListing('T03 数据库回滚');
    const slot2 = await pickSlot();
    const key2 = randomUUID();
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION m4a_fail_card_insert() RETURNS trigger AS $$
      BEGIN
        IF NEW.kind = 'RESERVATION_CARD' AND NEW.card_snapshot->>'note' = 'FORCE_CARD_FAILURE' THEN
          RAISE EXCEPTION 'injected card insert failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS m4a_fail_card_trigger ON conversation_entries');
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER m4a_fail_card_trigger BEFORE INSERT ON conversation_entries
      FOR EACH ROW EXECUTE FUNCTION m4a_fail_card_insert()
    `);
    try {
      const crashed = await postReservation(
        listing2,
        buyerA.token,
        { slotStart: slot2.start, locationId: enabledLocationId, note: 'FORCE_CARD_FAILURE' },
        key2,
      );
      expect(crashed.status).toBe(500);
      expect(await prisma.reservation.count({ where: { listingId: listing2 } })).toBe(0);
      expect(await prisma.conversation.count({ where: { listingId: listing2 } })).toBe(0);
      expect(await prisma.conversationEntry.count({ where: { reservationId: { not: null }, conversation: { listingId: listing2 } } })).toBe(0);
      expect(await prisma.idempotencyRecord.count({ where: { key: key2, scope: 'reservation.create' } })).toBe(0);
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing2 } })).status).toBe('ON_SALE');
      const audit = await prisma.auditLog.count({ where: { action: 'RESERVATION_CREATED', targetType: 'RESERVATION' } });
      expect(audit).toBeGreaterThanOrEqual(1);
    } finally {
      await dropCardFailureTrigger();
    }
    const recovered = await postReservation(
      listing2,
      buyerA.token,
      { slotStart: slot2.start, locationId: enabledLocationId, note: '故障恢复后重试' },
      key2,
    );
    expect(recovered.status).toBe(201);
    expect(await prisma.reservation.count({ where: { listingId: listing2 } })).toBe(1);
  });

  it('A3/T-02/T-04 concurrent buyers: one wins; retries replay; changed payload conflicts; replay survives later state changes', async () => {
    const listingId = await createListing('T02 并发预约');
    const slot = await pickSlot();
    const keyA = randomUUID();
    const keyB = randomUUID();
    const bodyA = { slotStart: slot.start, locationId: enabledLocationId, note: '买家A' };
    const bodyB = { slotStart: slot.start, locationId: enabledLocationId, note: '买家B' };
    const [first, second] = await Promise.all([
      postReservation(listingId, buyerA.token, bodyA, keyA),
      postReservation(listingId, buyerB.token, bodyB, keyB),
    ]);
    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const winner = first.status === 201 ? { buyer: buyerA, key: keyA, body: bodyA, response: first } : { buyer: buyerB, key: keyB, body: bodyB, response: second };
    const loser = first.status === 409 ? first : second;
    expect(loser.body.error).toMatchObject({ code: 'RESERVATION_CONFLICT' });
    const reservationId = winner.response.body.data.reservation.id as string;
    expect(await prisma.reservation.count({ where: { listingId } })).toBe(1);
    expect(await prisma.reservation.count({ where: { listingId, status: { in: ['PENDING_CONFIRMATION', 'CONFIRMED'] } } })).toBe(1);
    expect(await prisma.conversation.count({ where: { listingId } })).toBe(1);
    expect(await prisma.conversationEntry.count({ where: { kind: 'RESERVATION_CARD', reservationId } })).toBe(1);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('RESERVATION_PENDING');

    const replay = await postReservation(listingId, winner.buyer.token, winner.body, winner.key);
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(winner.response.body);
    expect(await prisma.reservation.count({ where: { listingId } })).toBe(1);
    expect(await prisma.conversationEntry.count({ where: { kind: 'RESERVATION_CARD', reservationId } })).toBe(1);

    const conflict = await postReservation(listingId, winner.buyer.token, { ...winner.body, note: '换了备注' }, winner.key);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toMatchObject({ code: 'IDEMPOTENCY_KEY_CONFLICT' });
    const anotherKey = await postReservation(listingId, winner.buyer.token, winner.body, randomUUID());
    expect(anotherKey.status).toBe(409);
    expect(anotherKey.body.error).toMatchObject({ code: 'RESERVATION_CONFLICT' });

    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${reservationId}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect((await expectedReservation(reservationId)).status).toBe('CONFIRMED');
    const replayAfterAccept = await postReservation(listingId, winner.buyer.token, winner.body, winner.key);
    expect(replayAfterAccept.status).toBe(201);
    expect(replayAfterAccept.body).toEqual(winner.response.body);
    expect(replayAfterAccept.body.data.reservation.status).toBe('PENDING_CONFIRMATION');
  });

  it('A3/T-04 concurrent same-key same-payload requests both replay 201 without a false conflict or 503', async () => {
    const listingId = await createListing('同键同载荷并发');
    const slot = await pickSlot();
    const key = randomUUID();
    const body = { slotStart: slot.start, locationId: enabledLocationId, note: '并发同键必须等待并重放' };
    const callsBefore = contentProvider.checkText.mock.calls.length;
    let providerStarted!: () => void;
    let releaseProvider!: () => void;
    const started = new Promise<void>((resolve) => {
      providerStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    contentProvider.checkText
      .mockImplementationOnce(async () => {
        providerStarted();
        await gate;
      })
      .mockImplementationOnce(async () => {
        // External detection runs outside DB locks, so an overlapping same-key request may check
        // the same text too; the final transaction still commits exactly one reservation/card.
        await gate;
      });
    try {
      const firstPromise = postReservation(listingId, buyerA.token, body, key).then((response) => response);
      await started;
      const secondPromise = postReservation(listingId, buyerA.token, body, key).then((response) => response);
      await new Promise((resolve) => setTimeout(resolve, 200));
      releaseProvider();
      const [first, second] = await Promise.all([firstPromise, secondPromise]);
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect(await prisma.reservation.count({ where: { listingId } })).toBe(1);
      expect(await prisma.conversationEntry.count({ where: { kind: 'RESERVATION_CARD', reservationId: first.body.data.reservation.id } })).toBe(1);
      expect(contentProvider.checkText.mock.calls.length - callsBefore).toBe(2);
    } finally {
      releaseProvider();
      contentProvider.checkText.mockReset();
      contentProvider.checkText.mockImplementation(async () => {
        if (failContent) {
          throw new Error('injected content provider outage');
        }
      });
    }
  });

  it('A3/A5 idempotency expiry is treated as new and batched cleanup deletes only expired rows', async () => {
    const listingId = await createListing('幂等过期重提');
    const first = await createReservation(listingId, buyerA);
    expect(first.response.status).toBe(201);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.reservationId}/cancel`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({})
      .expect(200);
    await prisma.idempotencyRecord.update({
      where: { userId_scope_key: { userId: buyerA.id, scope: 'reservation.create', key: first.key } },
      data: { createdAt: new Date(Date.now() - 7_200_000), expiresAt: new Date(Date.now() - 3_600_000) },
    });
    const again = await createReservation(listingId, buyerA, { key: first.key });
    expect(again.response.status).toBe(201);
    expect(again.reservationId).not.toBe(first.reservationId);

    const scope = `test.cleanup.${suffix}`;
    const hash = 'a'.repeat(64);
    for (let index = 1; index <= 3; index += 1) {
      await prisma.idempotencyRecord.create({
        data: {
          userId: buyerA.id,
          scope,
          key: randomUUID(),
          requestHash: hash,
          responseStatus: 200,
          responseJson: {},
          createdAt: new Date(`1999-12-${String(20 + index).padStart(2, '0')}T00:00:00.000Z`),
          expiresAt: new Date(`2000-01-${String(10 + index).padStart(2, '0')}T00:00:00.000Z`),
        },
      });
    }
    await prisma.idempotencyRecord.create({
      data: {
        userId: buyerA.id,
        scope,
        key: randomUUID(),
        requestHash: hash,
        responseStatus: 200,
        responseJson: {},
        createdAt: new Date('1999-12-20T00:00:00.000Z'),
        expiresAt: new Date('2001-01-01T00:00:00.000Z'),
      },
    });
    const cleaned = await reservations.runIdempotencyCleanupOnce(new Date('2000-02-01T00:00:00.000Z'), 1, 100);
    expect(cleaned).toEqual({ deleted: 3, batches: 3 });
    const remaining = await prisma.idempotencyRecord.findMany({ where: { userId: buyerA.id, scope } });
    expect(remaining).toHaveLength(1);
    expect(remaining[0].expiresAt.getUTCFullYear()).toBe(2001);
    expect(await reservations.runIdempotencyCleanupOnce(new Date('2000-02-01T00:00:00.000Z'), 1, 100)).toEqual({ deleted: 0, batches: 0 });
  });

  it('A4/T-07 accept and complete: strict roles/state, only seller completes once, completedDeals is live', async () => {
    const listingId = await createListing('T07 接受完成');
    const keepOnSale = await createListing('T07 同卖家在售');
    const beforeDetail = await request(app.getHttpServer())
      .get(`/api/v1/listings/${keepOnSale}`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    const completedBefore = beforeDetail.body.data.seller.completedDeals as number;
    const created = await createReservation(listingId, buyerA);
    expect(created.response.status).toBe(201);
    const id = created.reservationId;

    const forgedAccept = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ status: 'CONFIRMED', sellerId: seller.id })
      .expect(400);
    expect(forgedAccept.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect((await expectedReservation(id)).status).toBe('PENDING_CONFIRMATION');

    const buyerAccept = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/accept`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(409);
    expect(buyerAccept.body.error).toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      details: { latestStatus: 'PENDING_CONFIRMATION', listingStatus: 'RESERVATION_PENDING', reservation: { id } },
    });
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/accept`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(404);

    const accepted = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(accepted.body.data).toMatchObject({
      id,
      status: 'CONFIRMED',
      respondedAt: expect.any(String),
      completedAt: null,
      actions: { canAccept: false, canReject: false, canCancel: true, canComplete: true },
    });
    expect((await expectedReservation(id)).listing.status).toBe('RESERVED');
    const duplicateAccept = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(409);
    expect(duplicateAccept.body.error).toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      details: { latestStatus: 'CONFIRMED', listingStatus: 'RESERVED' },
    });
    const buyerComplete = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/complete`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(409);
    expect(buyerComplete.body.error.code).toBe('INVALID_STATE_TRANSITION');

    const publicAfterAccept = await request(app.getHttpServer())
      .get('/api/v1/listings?limit=50')
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    expect(publicAfterAccept.body.data.items.map((item: { id: string }) => item.id)).not.toContain(listingId);
    const sellerConversations = await request(app.getHttpServer())
      .get('/api/v1/conversations?limit=20')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(sellerConversations.status).toBe(200);

    const completed = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${id}/complete`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(completed.body.data).toMatchObject({
      id,
      status: 'COMPLETED',
      completedAt: expect.any(String),
      respondedAt: accepted.body.data.respondedAt,
      actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false },
    });
    expect((await expectedReservation(id)).listing.status).toBe('SOLD');
    for (const action of ['complete', 'cancel'] as const) {
      const conflict = await request(app.getHttpServer())
        .post(`/api/v1/reservations/${id}/${action}`)
        .set('Authorization', `Bearer ${action === 'complete' ? seller.token : buyerA.token}`)
        .send({})
        .expect(409);
      expect(conflict.body.error).toMatchObject({
        code: 'INVALID_STATE_TRANSITION',
        details: { latestStatus: 'COMPLETED', listingStatus: 'SOLD' },
      });
    }
    const afterDetail = await request(app.getHttpServer())
      .get(`/api/v1/listings/${keepOnSale}`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    expect(afterDetail.body.data.seller.completedDeals).toBe(completedBefore + 1);
    const vendorList = await request(app.getHttpServer())
      .get('/api/v1/listings?category=TEXTBOOK&limit=50')
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    const visible = vendorList.body.data.items.find((item: { id: string }) => item.id === keepOnSale);
    expect(visible.seller.completedDeals).toBe(completedBefore + 1);
    const mine = await request(app.getHttpServer())
      .get('/api/v1/me/listings?limit=50')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(mine.body.data.items.every((item: { seller: { completedDeals: number } }) => item.seller.completedDeals === completedBefore + 1)).toBe(true);
    expect(await prisma.reservation.count({ where: { sellerId: seller.id, status: 'COMPLETED' } })).toBe(completedBefore + 1);
  });

  it('A4/T-07 reject/cancel: role matrix, reason validation/content fail-closed, release listing for rebooking', async () => {
    const listingId = await createListing('T07 拒绝取消');
    const first = await createReservation(listingId, buyerA, { note: '第一笔' });
    expect(first.response.status).toBe(201);

    const tooLong = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.reservationId}/reject`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ reason: '不'.repeat(101) })
      .expect(422);
    expect(tooLong.body.error).toMatchObject({ code: 'REASON_TOO_LONG' });
    failContent = true;
    const contentDown = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.reservationId}/reject`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ reason: '时间不合适' })
      .expect(503);
    failContent = false;
    expect(contentDown.body.error).toMatchObject({ code: 'CONTENT_SECURITY_UNAVAILABLE' });
    expect((await expectedReservation(first.reservationId)).status).toBe('PENDING_CONFIRMATION');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('RESERVATION_PENDING');

    const buyerReject = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.reservationId}/reject`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({})
      .expect(409);
    expect(buyerReject.body.error).toMatchObject({ code: 'INVALID_STATE_TRANSITION', details: { latestStatus: 'PENDING_CONFIRMATION' } });
    const sellerCancelPending = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.reservationId}/cancel`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({})
      .expect(409);
    expect(sellerCancelPending.body.error.code).toBe('INVALID_STATE_TRANSITION');
    const rejected = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.reservationId}/reject`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ reason: '  时间不合适  ' })
      .expect(200);
    expect(rejected.body.data).toMatchObject({
      status: 'REJECTED',
      rejectReason: '时间不合适',
      respondedAt: expect.any(String),
      cancelReason: null,
      cancelledBy: null,
    });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('ON_SALE');
    const rejectAgain = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${first.reservationId}/reject`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({})
      .expect(409);
    expect(rejectAgain.body.error).toMatchObject({ details: { latestStatus: 'REJECTED', listingStatus: 'ON_SALE' } });

    const second = await createReservation(listingId, buyerB, { note: '第二笔' });
    expect(second.response.status).toBe(201);
    const buyerCancel = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${second.reservationId}/cancel`)
      .set('Authorization', `Bearer ${buyerB.token}`)
      .send({ reason: '  临时有事  ' })
      .expect(200);
    expect(buyerCancel.body.data).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'BUYER',
      cancelReason: '临时有事',
      cancelledAt: expect.any(String),
      respondedAt: null,
    });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('ON_SALE');
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${second.reservationId}/reject`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({})
      .expect(409);

    const third = await createReservation(listingId, buyerA, { note: '第三笔' });
    expect(third.response.status).toBe(201);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${third.reservationId}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    failContent = true;
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${third.reservationId}/cancel`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .send({ reason: '改期' })
      .expect(503);
    failContent = false;
    expect((await expectedReservation(third.reservationId)).status).toBe('CONFIRMED');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('RESERVED');
    const sellerCancelConfirmed = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${third.reservationId}/cancel`)
      .set('Authorization', `Bearer ${seller.token}`)
      .send({ reason: '线下已售出给他人' })
      .expect(200);
    expect(sellerCancelConfirmed.body.data).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'SELLER',
      cancelReason: '线下已售出给他人',
      respondedAt: expect.any(String),
    });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('ON_SALE');

    const fourth = await createReservation(listingId, buyerB, { note: '第四笔' });
    expect(fourth.response.status).toBe(201);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${fourth.reservationId}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    const buyerCancelConfirmed = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${fourth.reservationId}/cancel`)
      .set('Authorization', `Bearer ${buyerB.token}`)
      .send({})
      .expect(200);
    expect(buyerCancelConfirmed.body.data).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'BUYER',
      cancelReason: '',
    });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingId } })).status).toBe('ON_SALE');
  });

  it('A4/A5 overdue derived status: late accept persists EXPIRED, effective read is immediate, worker expires due pending only', async () => {
    const lateListing = await createListing('A5 迟到接受');
    const late = await createReservation(lateListing, buyerA);
    expect(late.response.status).toBe(201);
    await prisma.reservation.update({
      where: { id: late.reservationId },
      data: { confirmationDeadline: new Date(Date.now() - 1_000) },
    });
    const effective = await request(app.getHttpServer())
      .get(`/api/v1/reservations/${late.reservationId}`)
      .set('Authorization', `Bearer ${buyerA.token}`)
      .expect(200);
    expect(effective.body.data).toMatchObject({
      status: 'EXPIRED',
      actions: { canAccept: false, canReject: false, canCancel: false, canComplete: false },
    });
    expect((await expectedReservation(late.reservationId)).status).toBe('PENDING_CONFIRMATION');
    const lateAccept = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${late.reservationId}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(409);
    expect(lateAccept.body.error).toMatchObject({
      code: 'INVALID_STATE_TRANSITION',
      details: { latestStatus: 'EXPIRED', listingStatus: 'ON_SALE', reservation: { id: late.reservationId } },
    });
    expect((await expectedReservation(late.reservationId)).status).toBe('EXPIRED');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: lateListing } })).status).toBe('ON_SALE');
    const lateAudits = await prisma.auditLog.findMany({
      where: { targetType: 'RESERVATION', targetId: late.reservationId, action: 'RESERVATION_EXPIRED' },
    });
    expect(lateAudits).toHaveLength(1);
    expect(lateAudits[0].actorType).toBe('SYSTEM');

    const workerListing = await createListing('A5 任务到期');
    const workerCase = await createReservation(workerListing, buyerB);
    await prisma.reservation.update({
      where: { id: workerCase.reservationId },
      data: { confirmationDeadline: new Date(Date.now() - 2_000) },
    });
    const futureListing = await createListing('A5 未到期');
    const futureCase = await createReservation(futureListing, buyerC);
    const expiry = await reservations.runExpiryOnce(new Date());
    expect(expiry.acquired).toBe(true);
    expect(expiry.expired).toBeGreaterThanOrEqual(1);
    expect(expiry.failed).toBe(0);
    expect((await expectedReservation(workerCase.reservationId)).status).toBe('EXPIRED');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: workerListing } })).status).toBe('ON_SALE');
    expect((await expectedReservation(futureCase.reservationId)).status).toBe('PENDING_CONFIRMATION');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: futureListing } })).status).toBe('RESERVATION_PENDING');
    const workerAudit = await prisma.auditLog.count({
      where: { targetType: 'RESERVATION', targetId: workerCase.reservationId, action: 'RESERVATION_EXPIRED' },
    });
    expect(workerAudit).toBe(1);
  });

  it('A5/Q1 CONFIRMED just-overdue and >24h overdue stay CONFIRMED/RESERVED, never auto-resell, and remain actionable', async () => {
    const listingJust = await createListing('A5 刚逾期');
    const just = await createReservation(listingJust, buyerA);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${just.reservationId}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    const now = new Date();
    await prisma.reservation.update({
      where: { id: just.reservationId },
      data: {
        slotStart: new Date(now.getTime() - 1_800_000),
        slotEnd: new Date(now.getTime() - 1_000),
        confirmationDeadline: new Date(now.getTime() - 1_900_000),
      },
    });

    const listingDay = await createListing('A5 超过24小时');
    const day = await createReservation(listingDay, buyerB);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${day.reservationId}/accept`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    await prisma.reservation.update({
      where: { id: day.reservationId },
      data: {
        slotStart: new Date(now.getTime() - 26 * 3_600_000),
        slotEnd: new Date(now.getTime() - 25 * 3_600_000),
        confirmationDeadline: new Date(now.getTime() - 26 * 3_600_000 - 60_000),
      },
    });
    const worker = await reservations.runExpiryOnce(new Date());
    expect(worker.acquired).toBe(true);
    const justRow = await expectedReservation(just.reservationId);
    const dayRow = await expectedReservation(day.reservationId);
    expect(justRow.status).toBe('CONFIRMED');
    expect(justRow.listing.status).toBe('RESERVED');
    expect(dayRow.status).toBe('CONFIRMED');
    expect(dayRow.listing.status).toBe('RESERVED');
    const publicList = await request(app.getHttpServer())
      .get('/api/v1/listings?limit=50')
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    expect(publicList.body.data.items.map((item: { id: string }) => item.id)).not.toContain(listingDay);
    const search = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'A5 超过24小时' })
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    expect(search.body.data.items).toEqual([]);
    const buyerView = await request(app.getHttpServer())
      .get(`/api/v1/reservations/${day.reservationId}`)
      .set('Authorization', `Bearer ${buyerB.token}`)
      .expect(200);
    expect(buyerView.body.data).toMatchObject({
      status: 'CONFIRMED',
      isOverdue: true,
      actions: { canCancel: true, canComplete: false },
    });
    const sellerView = await request(app.getHttpServer())
      .get(`/api/v1/reservations/${just.reservationId}`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(sellerView.body.data).toMatchObject({
      status: 'CONFIRMED',
      isOverdue: true,
      actions: { canCancel: true, canComplete: true },
    });
    const completed = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${just.reservationId}/complete`)
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    expect(completed.body.data.status).toBe('COMPLETED');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingJust } })).status).toBe('SOLD');
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/reservations/${day.reservationId}/cancel`)
      .set('Authorization', `Bearer ${buyerB.token}`)
      .send({ reason: '超过约定时间未成交' })
      .expect(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listingDay } })).status).toBe('ON_SALE');
  });

  it('A5 expiry worker vs seller accept are mutually exclusive under real PostgreSQL concurrency', async () => {
    const listingId = await createListing('A5 到期接受竞争');
    const created = await createReservation(listingId, buyerA);
    const deadline = new Date(Date.now() + 5_000);
    await prisma.reservation.update({ where: { id: created.reservationId }, data: { confirmationDeadline: deadline } });
    const future = new Date(Date.now() + 6_000);
    const [accept, expiry] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/reservations/${created.reservationId}/accept`)
        .set('Authorization', `Bearer ${seller.token}`),
      reservations.runExpiryOnce(future),
    ]);
    const stored = await expectedReservation(created.reservationId);
    if (accept.status === 200) {
      expect(stored.status).toBe('CONFIRMED');
      expect(stored.listing.status).toBe('RESERVED');
      expect(expiry.expired).toBe(0);
    } else {
      expect(accept.status).toBe(409);
      expect(accept.body.error).toMatchObject({ details: { latestStatus: 'EXPIRED', listingStatus: 'ON_SALE' } });
      expect(stored.status).toBe('EXPIRED');
      expect(stored.listing.status).toBe('ON_SALE');
      expect(expiry.expired).toBeLessThanOrEqual(1);
      const audits = await prisma.auditLog.count({
        where: { targetType: 'RESERVATION', targetId: created.reservationId, action: 'RESERVATION_EXPIRED' },
      });
      expect(audits).toBe(1);
    }
  });

  it('A4 seller list puts live pending first and effective EXPIRED after it, with pendingCount excluding due stored-pending', async () => {
    const liveListing = await createListing('卖家列表待确认置顶');
    const dueListing = await createListing('卖家列表已到期未清理');
    const live = await createReservation(liveListing, buyerA);
    const due = await createReservation(dueListing, buyerB);
    expect(live.response.status).toBe(201);
    expect(due.response.status).toBe(201);
    await prisma.reservation.update({
      where: { id: due.reservationId },
      data: { confirmationDeadline: new Date(Date.now() - 1_000) },
    });
    const list = await request(app.getHttpServer())
      .get('/api/v1/me/reservations?role=seller&limit=50')
      .set('Authorization', `Bearer ${seller.token}`)
      .expect(200);
    const items = list.body.data.items as Array<{ id: string; status: string }>;
    const liveIndex = items.findIndex((item) => item.id === live.reservationId);
    const dueIndex = items.findIndex((item) => item.id === due.reservationId);
    expect(liveIndex).toBeGreaterThanOrEqual(0);
    expect(dueIndex).toBeGreaterThanOrEqual(0);
    expect(liveIndex).toBeLessThan(dueIndex);
    expect(items.find((item) => item.id === due.reservationId)?.status).toBe('EXPIRED');
    const expectedPending = await prisma.reservation.count({
      where: { sellerId: seller.id, status: 'PENDING_CONFIRMATION', confirmationDeadline: { gt: new Date() } },
    });
    expect(list.body.meta).toMatchObject({ role: 'seller', pendingCount: expectedPending });
    expect((await expectedReservation(due.reservationId)).status).toBe('PENDING_CONFIRMATION');
  });

  it('A5 scheduler advisory lock excludes overlap and a single candidate failure does not block the batch', async () => {
    const locked = await prisma.$transaction(async (tx) => {
      const acquired = await tx.$queryRaw<Array<{ acquired: boolean }>>`
        SELECT pg_try_advisory_lock(731947201::bigint) AS acquired
      `;
      expect(acquired[0].acquired).toBe(true);
      try {
        return await reservations.runExpiryOnce(new Date());
      } finally {
        await tx.$executeRaw`SELECT pg_advisory_unlock(731947201::bigint)`;
      }
    });
    expect(locked).toEqual({ acquired: false, candidates: 0, expired: 0, failed: 0 });

    const failListing = await createListing('A5 失败笔');
    const okListing = await createListing('A5 成功笔');
    const failing = await createReservation(failListing, buyerA, { note: 'EXPIRE_TASK_FAIL' });
    const ok = await createReservation(okListing, buyerB, { note: '正常到期' });
    const now = new Date();
    await prisma.reservation.update({
      where: { id: failing.reservationId },
      data: { confirmationDeadline: new Date(now.getTime() - 2_000) },
    });
    await prisma.reservation.update({
      where: { id: ok.reservationId },
      data: { confirmationDeadline: new Date(now.getTime() - 1_000) },
    });
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION m4a_fail_expiry_update() RETURNS trigger AS $$
      BEGIN
        IF OLD.note = 'EXPIRE_TASK_FAIL' AND NEW.status = 'EXPIRED' THEN
          RAISE EXCEPTION 'injected expiry failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS m4a_fail_expiry_trigger ON reservations');
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER m4a_fail_expiry_trigger BEFORE UPDATE ON reservations
      FOR EACH ROW EXECUTE FUNCTION m4a_fail_expiry_update()
    `);
    try {
      const result = await reservations.runExpiryOnce(new Date(), 50);
      expect(result.acquired).toBe(true);
      expect(result.failed).toBeGreaterThanOrEqual(1);
      expect(result.expired).toBeGreaterThanOrEqual(1);
      expect((await expectedReservation(failing.reservationId)).status).toBe('PENDING_CONFIRMATION');
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: failListing } })).status).toBe('RESERVATION_PENDING');
      expect((await expectedReservation(ok.reservationId)).status).toBe('EXPIRED');
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: okListing } })).status).toBe('ON_SALE');
    } finally {
      await dropExpiryFailureTrigger();
    }
    const retry = await reservations.runExpiryOnce(new Date());
    expect(retry.failed).toBe(0);
    expect((await expectedReservation(failing.reservationId)).status).toBe('EXPIRED');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: failListing } })).status).toBe('ON_SALE');
  });

  it('A5/T-13 booking setting changes only affect future slots, never a stored reservation slotEnd/deadline snapshot', async () => {
    const listingId = await createListing('T13 快照');
    const farSlot = await pickSlot(60, true);
    const created = await createReservation(listingId, buyerA, { slotStart: farSlot.start, note: '远时段快照' });
    expect(created.response.status).toBe(201);
    const before = await expectedReservation(created.reservationId);
    expect(before.slotEnd.toISOString()).toBe(farSlot.end);
    const ttlMs = 24 * 3_600_000;
    expect(before.confirmationDeadline.getTime() - before.createdAt.getTime()).toBeLessThanOrEqual(ttlMs + 2);
    expect(before.confirmationDeadline.getTime() - before.createdAt.getTime()).toBeGreaterThan(ttlMs - 2);
    expect(before.slotStart.getTime() - before.confirmationDeadline.getTime()).toBeGreaterThan(0);
    await setBooking({ ...DEFAULT_BOOKING, bookingDays: 3, slotMinutes: 45, dayStart: '10:00', dayEnd: '20:15' });
    try {
      const changedConfig = await request(app.getHttpServer())
        .get('/api/v1/config/booking')
        .set('Authorization', `Bearer ${buyerA.token}`)
        .expect(200);
      expect(changedConfig.body.data).toMatchObject({ bookingDays: 3, slotMinutes: 45, dayStart: '10:00', dayEnd: '20:15' });
      expect(changedConfig.body.data.slots.every((slot: { start: string; end: string }) => Date.parse(slot.end) - Date.parse(slot.start) === 45 * 60_000)).toBe(true);
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/reservations/${created.reservationId}`)
        .set('Authorization', `Bearer ${buyerA.token}`)
        .expect(200);
      expect(detail.body.data).toMatchObject({
        slotStart: before.slotStart.toISOString(),
        slotEnd: before.slotEnd.toISOString(),
        confirmationDeadline: before.confirmationDeadline.toISOString(),
      });
      const after = await expectedReservation(created.reservationId);
      expect(after.slotEnd.toISOString()).toBe(farSlot.end);
      expect(after.confirmationDeadline.toISOString()).toBe(before.confirmationDeadline.toISOString());
      const oldSlotRetry = await postReservation(
        await createListing('T13 新配置网格'),
        buyerB.token,
        { slotStart: farSlot.start, locationId: enabledLocationId },
      );
      expect(oldSlotRetry.status).toBe(422);
      expect(oldSlotRetry.body.error).toMatchObject({ code: 'SLOT_NOT_BOOKABLE' });
    } finally {
      await setBooking();
    }
  });

  it('T-12 security: nonparticipants get 404, banned users remain read-only, unverified and own-listing writes are denied', async () => {
    const listingId = await createListing('T12 权限');
    const created = await createReservation(listingId, buyerC);
    expect(created.response.status).toBe(201);
    const reservationId = created.reservationId;
    await request(app.getHttpServer())
      .get(`/api/v1/reservations/${reservationId}`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(404);
    await request(app.getHttpServer())
      .get('/api/v1/conversations?limit=20')
      .set('Authorization', `Bearer ${outsider.token}`)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/reservations/${reservationId}/complete`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({})
      .expect(404);
    const unverified = await createStudent('unverified', false);
    await request(app.getHttpServer())
      .get('/api/v1/config/booking')
      .set('Authorization', `Bearer ${unverified.token}`)
      .expect(403);
    const unverifiedCreate = await postReservation(listingId, unverified.token, { slotStart: (await pickSlot()).start, locationId: enabledLocationId });
    expect(unverifiedCreate.status).toBe(403);
    expect(unverifiedCreate.body.error).toMatchObject({ code: 'VERIFICATION_REQUIRED' });

    await prisma.user.update({ where: { id: buyerC.id }, data: { status: 'BANNED', bannedAt: new Date() } });
    try {
      const readExists = await request(app.getHttpServer())
        .get(`/api/v1/reservations/${reservationId}`)
        .set('Authorization', `Bearer ${buyerC.token}`)
        .expect(200);
      expect(readExists.body.data.id).toBe(reservationId);
      await request(app.getHttpServer())
        .get('/api/v1/me/reservations?role=buyer')
        .set('Authorization', `Bearer ${buyerC.token}`)
        .expect(200);
      const bannedCancel = await request(app.getHttpServer())
        .post(`/api/v1/reservations/${reservationId}/cancel`)
        .set('Authorization', `Bearer ${buyerC.token}`)
        .send({})
        .expect(403);
      expect(bannedCancel.body.error).toMatchObject({ code: 'ACCOUNT_BANNED' });
      const bannedCreate = await postReservation(await createListing('T12 封禁新增'), buyerC.token, {
        slotStart: (await pickSlot()).start,
        locationId: enabledLocationId,
      });
      expect(bannedCreate.status).toBe(403);
      expect(bannedCreate.body.error).toMatchObject({ code: 'ACCOUNT_BANNED' });
      expect((await expectedReservation(reservationId)).status).toBe('PENDING_CONFIRMATION');
    } finally {
      await prisma.user.update({ where: { id: buyerC.id }, data: { status: 'ACTIVE', bannedAt: null, bannedReason: null } });
    }
  });
});
