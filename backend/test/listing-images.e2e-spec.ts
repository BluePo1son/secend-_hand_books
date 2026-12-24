import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/prisma/prisma.service';

const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
]);
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('Listing seller images (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const sellerOpenid = `fake:jest-images-seller-${suffix}`;
  const otherOpenid = `fake:jest-images-other-${suffix}`;
  const unverifiedOpenid = `fake:jest-images-unverified-${suffix}`;
  let sellerToken = '';
  let sellerId = '';
  let otherToken = '';
  let unverifiedToken = '';
  const listingIds: string[] = [];

  async function login(openid: string): Promise<{ token: string; id: string }> {
    const loginResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: openid.replace(/^fake:/, '') })
      .expect(200);
    return { token: loginResponse.body.data.token, id: loginResponse.body.data.user.id };
  }

  async function createVerified(openid: string): Promise<{ token: string; id: string }> {
    const account = await login(openid);
    await prisma.user.update({
      where: { id: account.id },
      data: { campusVerificationStatus: 'VERIFIED', verifiedAt: new Date() },
    });
    return account;
  }

  async function upload(token: string, bytes: Buffer = JPEG_BYTES, filename = 'book.jpg'): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/listings/images')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', bytes, { filename, contentType: 'image/jpeg' })
      .expect(201);
    return response.body.data.imageKey as string;
  }

  function listingPayload(imageKeys: string[]) {
    return {
      category: 'TEXTBOOK',
      title: `实拍图测试书 ${suffix}`,
      originalPriceCents: 6800,
      priceCents: 2800,
      conditionLevel: 'LIKE_NEW_90',
      conditionNote: '实拍图必填测试用书况说明，页面完整无缺页。',
      imageKeys,
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const seller = await createVerified(sellerOpenid);
    sellerToken = seller.token;
    sellerId = seller.id;
    otherToken = (await createVerified(otherOpenid)).token;
    unverifiedToken = (await login(unverifiedOpenid)).token;
  });

  afterAll(async () => {
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    const users = await prisma.user.findMany({
      where: { openid: { in: [sellerOpenid, otherOpenid, unverifiedOpenid] } },
    });
    const userIds = users.map((user) => user.id);
    await prisma.idempotencyRecord.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userSession.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    const uploadRoot = resolve(process.env.UPLOAD_DIR ?? 'uploads');
    for (const userId of userIds) {
      const directory = resolve(uploadRoot, 'listings', userId);
      if (existsSync(directory)) {
        rmSync(directory, { recursive: true, force: true });
      }
    }
    await app.close();
  });

  it('requires authentication, verification and a valid image file for uploads', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/listings/images')
      .attach('file', JPEG_BYTES, { filename: 'book.jpg', contentType: 'image/jpeg' })
      .expect(401);

    const unverified = await request(app.getHttpServer())
      .post('/api/v1/listings/images')
      .set('Authorization', `Bearer ${unverifiedToken}`)
      .attach('file', JPEG_BYTES, { filename: 'book.jpg', contentType: 'image/jpeg' })
      .expect(403);
    expect(unverified.body.error).toMatchObject({ code: 'VERIFICATION_REQUIRED' });

    const missing = await request(app.getHttpServer())
      .post('/api/v1/listings/images')
      .set('Authorization', `Bearer ${sellerToken}`)
      .expect(400);
    expect(missing.body.error).toMatchObject({ code: 'LISTING_IMAGE_REQUIRED' });

    const unsupported = await request(app.getHttpServer())
      .post('/api/v1/listings/images')
      .set('Authorization', `Bearer ${sellerToken}`)
      .attach('file', Buffer.from('not an image'), { filename: 'note.txt', contentType: 'text/plain' })
      .expect(422);
    expect(unsupported.body.error).toMatchObject({ code: 'UNSUPPORTED_LISTING_IMAGE_TYPE' });

    const tooLarge = await request(app.getHttpServer())
      .post('/api/v1/listings/images')
      .set('Authorization', `Bearer ${sellerToken}`)
      .attach('file', Buffer.concat([JPEG_BYTES, Buffer.alloc(5 * 1024 * 1024)]), {
        filename: 'large.jpg',
        contentType: 'image/jpeg',
      });
    expect(tooLarge.status).toBe(413);
  });

  it('stores uploaded photos under the seller directory and serves them statically', async () => {
    const jpgKey = await upload(sellerToken);
    expect(jpgKey).toMatch(
      new RegExp(`^/uploads/listings/${sellerId}/[0-9a-f-]{36}\\.jpg$`),
    );
    const pngKey = await upload(sellerToken, PNG_BYTES, 'cover.png');
    expect(pngKey).toMatch(
      new RegExp(`^/uploads/listings/${sellerId}/[0-9a-f-]{36}\\.png$`),
    );

    const served = await request(app.getHttpServer()).get(jpgKey).expect(200);
    expect(served.headers['content-type']).toContain('image/jpeg');
    expect(Number(served.headers['content-length'])).toBe(JPEG_BYTES.length);
  });

  it('requires 1–4 owned image keys to publish and persists them in order', async () => {
    const firstKey = await upload(sellerToken);
    const secondKey = await upload(sellerToken, PNG_BYTES, 'second.png');
    const otherKey = await upload(otherToken);

    const noImages = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ ...listingPayload([]), imageKeys: undefined })
      .expect(400);
    expect(noImages.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const emptyImages = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send(listingPayload([]))
      .expect(400);
    expect(emptyImages.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const tooMany = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send(listingPayload([firstKey, secondKey, firstKey, secondKey, firstKey]))
      .expect(400);
    expect(tooMany.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const foreign = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send(listingPayload([otherKey]))
      .expect(422);
    expect(foreign.body.error).toMatchObject({ code: 'LISTING_IMAGE_INVALID' });

    const missingFile = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send(listingPayload([`/uploads/listings/${sellerId}/${randomUUID()}.jpg`]))
      .expect(422);
    expect(missingFile.body.error).toMatchObject({ code: 'LISTING_IMAGE_INVALID' });

    const legacyAuthor = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ ...listingPayload([firstKey]), author: '不应该再接收' })
      .expect(400);
    expect(legacyAuthor.body.error).toMatchObject({ code: 'VALIDATION_ERROR' });

    const created = await request(app.getHttpServer())
      .post('/api/v1/listings')
      .set('Authorization', `Bearer ${sellerToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({ ...listingPayload([firstKey, secondKey]), priceCents: 1900 })
      .expect(201);
    listingIds.push(created.body.data.id);
    expect(created.body.data).toMatchObject({
      coverSource: 'SELLER',
      coverImageKey: firstKey,
      imageKeys: [firstKey, secondKey],
    });
    expect(created.body.data).not.toHaveProperty('author');

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/listings/${created.body.data.id}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(detail.body.data).toMatchObject({
      coverSource: 'SELLER',
      coverImageKey: firstKey,
      imageKeys: [firstKey, secondKey],
    });

    const replaced = await request(app.getHttpServer())
      .put(`/api/v1/listings/${created.body.data.id}`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ imageKeys: [secondKey] })
      .expect(200);
    expect(replaced.body.data).toMatchObject({
      coverSource: 'SELLER',
      coverImageKey: secondKey,
      imageKeys: [secondKey],
    });

    const foreignUpdate = await request(app.getHttpServer())
      .put(`/api/v1/listings/${created.body.data.id}`)
      .set('Authorization', `Bearer ${sellerToken}`)
      .send({ imageKeys: [otherKey] })
      .expect(422);
    expect(foreignUpdate.body.error).toMatchObject({ code: 'LISTING_IMAGE_INVALID' });
  });
});
