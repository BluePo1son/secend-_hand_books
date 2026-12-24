import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

describe('M3 title search (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const sellerOpenid = `fake:jest-m3-search-seller-${suffix}`;
  const plainOpenid = `fake:jest-m3-search-plain-${suffix}`;
  let sellerToken = '';
  let sellerId = '';
  let sellerImageKey = '';
  let plainToken = '';
  const listingIds: string[] = [];

  async function uploadSellerImage(token: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/listings/images')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), {
        filename: 'book.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);
    return response.body.data.imageKey as string;
  }

  async function createVerifiedStudent(openid: string): Promise<{ token: string; id: string }> {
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

  async function publish(
    title: string,
    status: 'ON_SALE' | 'SOLD' | 'DELISTED' = 'ON_SALE',
    at?: Date,
  ) {
    const listing = await prisma.listing.create({
      data: {
        sellerId,
        category: 'TEXTBOOK',
        title,
        titleSearch: title.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en'),
        originalPriceCents: 6900,
        priceCents: 3000,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: '测试用书况说明，内容完整无缺页。',
        status,
        ...(at ? { firstPublishedAt: at } : {}),
      },
    });
    listingIds.push(listing.id);
    return listing;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const seller = await createVerifiedStudent(sellerOpenid);
    sellerToken = seller.token;
    sellerId = seller.id;
    sellerImageKey = await uploadSellerImage(sellerToken);
    plainToken = (await createVerifiedStudent(plainOpenid)).token;
  });

  afterAll(async () => {
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    const users = await prisma.user.findMany({ where: { openid: { in: [sellerOpenid, plainOpenid] } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: users.map((user) => user.id) } } });
    await prisma.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
    await app.close();
  });

  it('matches only ON_SALE listing titles with NFKC/whitespace/case normalization', async () => {
    // Publish through the real API so title_search persistence is exercised.
    const created = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        category: 'TEXTBOOK',
        title: 'Ｌｉｎｅａｒ   Algebra 100% 入门',
        originalPriceCents: 8800,
        priceCents: 4200,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: '仅用于搜索测试的书况说明 uniqueNoteNeedle。',
        imageKeys: [sellerImageKey],
      })
      .expect(201);
    listingIds.push(created.body.data.id);
    const dot = await publish('C++_程序设计');
    const sold = await publish('仅已售出的独特关键词', 'SOLD');
    const delisted = await publish('仅已下架的独特关键词', 'DELISTED');

    const normalizedMatch = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '  linear   ALGEBRA  ' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(normalizedMatch.body.data.items.map((item: { id: string }) => item.id)).toEqual([
      created.body.data.id,
    ]);
    expect(normalizedMatch.body.data.nextCursor).toBeNull();

    const fullwidthQuery = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'ｌｉｎｅａｒ ａｌｇｅｂｒａ' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(fullwidthQuery.body.data.items[0]).toMatchObject({
      id: created.body.data.id,
      title: 'Ｌｉｎｅａｒ   Algebra 100% 入门',
      coverPlaceholder: 'cover_textbook',
    });
    expect(fullwidthQuery.body.data.items[0]).not.toHaveProperty('titleSearch');

    const noteSearch = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'uniqueNoteNeedle' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(noteSearch.body.data).toEqual({ items: [], nextCursor: null });

    const percent = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '%' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(percent.body.data.items.map((item: { id: string }) => item.id)).toEqual([created.body.data.id]);

    const underscore = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '_' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(underscore.body.data.items.map((item: { id: string }) => item.id)).toEqual([dot.id]);

    const backslashBook = await publish('C\\C++ 路径处理');
    const backslash = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '\\' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(backslash.body.data.items.map((item: { id: string }) => item.id)).toEqual([backslashBook.id]);

    const soldSearch = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '仅已售出的独特关键词' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(soldSearch.body.data.items).toEqual([]);

    const delistedSearch = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '仅已下架的独特关键词' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(delistedSearch.body.data.items).toEqual([]);
    expect(sold.id).toBeDefined();
    expect(delisted.id).toBeDefined();
  });

  it('paginates matches by firstPublishedAt DESC and id DESC without duplicates', async () => {
    const base = Date.parse('2026-12-23T00:00:00.000Z');
    const pageA = await publish('分页书名检索 常用词 A', 'ON_SALE', new Date(base - 1000));
    const pageB = await publish('分页书名检索 常用词 B', 'ON_SALE', new Date(base - 3000));
    const pageC = await publish('分页书名检索 常用词 C', 'ON_SALE', new Date(base - 2000));
    await publish('分页书名检索 已下架', 'DELISTED', new Date(base - 500));

    const first = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '分页书名检索', limit: '1' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(first.body.data.items.map((item: { id: string }) => item.id)).toEqual([pageA.id]);
    expect(first.body.data.nextCursor).toEqual(expect.any(String));

    const second = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '分页书名检索', limit: '1', cursor: first.body.data.nextCursor })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(second.body.data.items.map((item: { id: string }) => item.id)).toEqual([pageC.id]);

    const third = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: '分页书名检索', limit: '1', cursor: second.body.data.nextCursor })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(third.body.data.items.map((item: { id: string }) => item.id)).toEqual([pageB.id]);
    expect(third.body.data.nextCursor).toBeNull();
  });

  it('rejects invalid search input and requires verified student access', async () => {
    const missing = await request(app.getHttpServer())
      .get('/api/v1/search')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(400);
    expect(missing.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const blank = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: ' \t\n　' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(400);
    expect(blank.body.error).toMatchObject({ code: 'INVALID_SEARCH_QUERY' });

    const tooLong = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'a'.repeat(31) })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(400);
    expect(tooLong.body.error).toMatchObject({ code: 'SEARCH_QUERY_TOO_LONG' });

    const maxLength = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'a'.repeat(30) })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(maxLength.body.data).toEqual({ items: [], nextCursor: null });

    const paddedValid = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: `${' '.repeat(240)}linear` })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(200);
    expect(paddedValid.body.data.items.length).toBeGreaterThan(0);

    const badLimit = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'linear', limit: '51' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(400);
    expect(badLimit.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const badCursor = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'linear', cursor: 'not-a-cursor' })
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(400);
    expect(badCursor.body.error).toMatchObject({ code: 'INVALID_CURSOR' });

    const unauthenticated = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'linear' })
      .expect(401);
    expect(unauthenticated.body.error).toMatchObject({ code: 'AUTH_REQUIRED' });

    // plainToken is verified as well and can search with no matches.
    const noMatch = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ q: 'zz-no-such-title' })
      .set('Authorization', `Bearer ${plainToken}`)
      .expect(200);
    expect(noMatch.body.data).toEqual({ items: [], nextCursor: null });
  });
});
