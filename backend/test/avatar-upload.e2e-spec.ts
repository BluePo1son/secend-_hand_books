import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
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

describe('User avatar upload (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const userOpenid = `fake:jest-avatar-user-${suffix}`;
  const bannedOpenid = `fake:jest-avatar-banned-${suffix}`;
  let token = '';
  let userId = '';
  let bannedToken = '';
  let bannedUserId = '';

  async function login(openid: string): Promise<{ token: string; id: string }> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/wechat-login')
      .send({ code: openid.replace(/^fake:/, '') })
      .expect(200);
    return { token: response.body.data.token, id: response.body.data.user.id };
  }

  async function uploadAvatar(authToken: string, bytes: Buffer = JPEG_BYTES, filename = 'avatar.jpg', contentType = 'image/jpeg') {
    return request(app.getHttpServer())
      .post('/api/v1/me/avatar')
      .set('Authorization', `Bearer ${authToken}`)
      .attach('file', bytes, { filename, contentType });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    const user = await login(userOpenid);
    token = user.token;
    userId = user.id;
    const banned = await login(bannedOpenid);
    bannedToken = banned.token;
    bannedUserId = banned.id;
    await prisma.user.update({ where: { id: bannedUserId }, data: { status: 'BANNED' } });
  });

  afterAll(async () => {
    const ids = [userId, bannedUserId];
    await prisma.userSession.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    const uploadRoot = resolve(process.env.UPLOAD_DIR ?? 'uploads');
    for (const id of ids) {
      const directory = resolve(uploadRoot, 'avatars', id);
      if (existsSync(directory)) {
        rmSync(directory, { recursive: true, force: true });
      }
    }
    await app.close();
  });

  it('requires login, active account and a valid image file', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/me/avatar')
      .attach('file', JPEG_BYTES, { filename: 'avatar.jpg', contentType: 'image/jpeg' })
      .expect(401);

    const banned = await uploadAvatar(bannedToken);
    expect(banned.status).toBe(403);
    expect(banned.body.error).toMatchObject({ code: 'ACCOUNT_BANNED' });

    const missing = await request(app.getHttpServer())
      .post('/api/v1/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(missing.body.error).toMatchObject({ code: 'AVATAR_IMAGE_REQUIRED' });

    const unsupported = await uploadAvatar(token, Buffer.from('not an image'), 'note.txt', 'text/plain');
    expect(unsupported.status).toBe(422);
    expect(unsupported.body.error).toMatchObject({ code: 'UNSUPPORTED_AVATAR_IMAGE_TYPE' });

    const tooLarge = await uploadAvatar(
      token,
      Buffer.concat([JPEG_BYTES, Buffer.alloc(5 * 1024 * 1024)]),
    );
    expect(tooLarge.status).toBe(413);
  });

  it('stores uploaded avatars, serves them statically and keeps profile updates in sync', async () => {
    const first = await uploadAvatar(token);
    expect(first.status).toBe(200);
    const firstKey = first.body.data.avatarKey as string;
    expect(firstKey).toMatch(new RegExp(`^/uploads/avatars/${userId}/[0-9a-f-]{36}\\.jpg$`));
    expect(first.body.data).toMatchObject({ id: userId, avatarKey: firstKey });

    const served = await request(app.getHttpServer()).get(firstKey).expect(200);
    expect(served.headers['content-type']).toContain('image/jpeg');

    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(me.body.data.avatarKey).toBe(firstKey);

    // PUT /me only accepts the three preset keys; uploaded keys are issued by the upload route.
    const forged = await request(app.getHttpServer())
      .put('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarKey: firstKey })
      .expect(422);
    expect(forged.body.error).toMatchObject({ code: 'AVATAR_INVALID' });

    const renamed = await request(app.getHttpServer())
      .put('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ nickname: '头像测试同学' })
      .expect(200);
    expect(renamed.body.data).toMatchObject({ nickname: '头像测试同学', avatarKey: firstKey });

    const second = await uploadAvatar(token, PNG_BYTES, 'avatar.png', 'image/png');
    expect(second.status).toBe(200);
    const secondKey = second.body.data.avatarKey as string;
    expect(secondKey).toMatch(new RegExp(`^/uploads/avatars/${userId}/[0-9a-f-]{36}\\.png$`));
    expect(secondKey).not.toBe(firstKey);
    await request(app.getHttpServer()).get(firstKey).expect(404);
    await request(app.getHttpServer()).get(secondKey).expect(200);

    const switched = await request(app.getHttpServer())
      .put('/api/v1/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ avatarKey: 'avatar_leaf' })
      .expect(200);
    expect(switched.body.data.avatarKey).toBe('avatar_leaf');
    await request(app.getHttpServer()).get(secondKey).expect(404);
  });
});
