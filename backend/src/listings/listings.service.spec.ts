import { ContentSecurityProvider } from '../integrations/content-security/content-security.port';
import { PrismaService } from '../prisma/prisma.service';
import { ListingImagesService } from './listing-images.service';
import { ListingsService } from './listings.service';

describe('ListingsService public text safety and seller images', () => {
  const imageKey =
    '/uploads/listings/11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg';

  function buildService() {
    const now = new Date('2026-12-22T08:00:00.000Z');
    const seller = {
      id: '11111111-1111-4111-8111-111111111111',
      nickname: '书巷同学',
      avatarKey: 'avatar_default',
      campusVerificationStatus: 'VERIFIED',
    };
    const create = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: '22222222-2222-4222-8222-222222222222',
      ...data,
      firstPublishedAt: now,
      createdAt: now,
      updatedAt: now,
      seller,
    }));
    const client: Record<string, any> = {
      $executeRaw: jest.fn().mockResolvedValue(0),
      idempotencyRecord: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
      },
      reservation: {
        count: jest.fn().mockResolvedValue(0),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ status: 'ACTIVE' }]),
      listing: { create },
    };
    client.$transaction = jest.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback(client),
    );
    const prisma = client as unknown as PrismaService;
    const content: jest.Mocked<ContentSecurityProvider> = {
      checkText: jest.fn().mockResolvedValue(undefined),
    };
    const listingImages = {
      assertOwnedImageKeys: jest.fn(),
    } as unknown as ListingImagesService;
    const service = new ListingsService(prisma, { get: () => 24 } as never, content, listingImages);
    return { service, content, listingImages, create };
  }

  it('submits title and condition note to content security and persists required seller images', async () => {
    const { service, content, listingImages, create } = buildService();
    const sellerId = '11111111-1111-4111-8111-111111111111';

    const result = await service.create(
      { id: sellerId, openid: 'fake:image-check' },
      {
        category: 'LITERATURE',
        title: '活着',
        originalPriceCents: 4500,
        priceCents: 1800,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: '读完一遍，内页干净无笔记，书脊和封面保存完好。',
        imageKeys: [imageKey],
      },
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    );

    expect(listingImages.assertOwnedImageKeys).toHaveBeenCalledWith(sellerId, [imageKey]);
    expect(content.checkText).toHaveBeenCalledTimes(2);
    expect(content.checkText).toHaveBeenCalledWith({
      scene: 'listing_title',
      openid: 'fake:image-check',
      text: '活着',
    });
    expect(content.checkText).toHaveBeenCalledWith({
      scene: 'listing_note',
      openid: 'fake:image-check',
      text: '读完一遍，内页干净无笔记，书脊和封面保存完好。',
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          coverSource: 'SELLER',
          coverImageKey: imageKey,
          imageKeys: [imageKey],
        }),
      }),
    );
    expect(result.data).toMatchObject({
      coverSource: 'SELLER',
      coverImageKey: imageKey,
      imageKeys: [imageKey],
    });
    expect(result.data).not.toHaveProperty('author');
  });
});
