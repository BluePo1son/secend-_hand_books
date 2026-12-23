import { ContentSecurityProvider } from '../integrations/content-security/content-security.port';
import { PrismaService } from '../prisma/prisma.service';
import { ListingsService } from './listings.service';

describe('ListingsService public text safety', () => {
  it('submits title, author, and condition note to the content security provider on create', async () => {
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
    client.$transaction = jest.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(client));
    const prisma = client as unknown as PrismaService;
    const content: jest.Mocked<ContentSecurityProvider> = {
      checkText: jest.fn().mockResolvedValue(undefined),
    };
    const service = new ListingsService(prisma, { get: () => 24 } as never, content);

    await service.create(
      { id: seller.id, openid: 'fake:author-check' },
      {
        category: 'LITERATURE',
        title: '活着',
        author: '余华',
        originalPriceCents: 4500,
        priceCents: 1800,
        conditionLevel: 'LIKE_NEW_90',
        conditionNote: '读完一遍，内页干净无笔记，书脊和封面保存完好。',
      },
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    );

    expect(content.checkText).toHaveBeenCalledTimes(3);
    expect(content.checkText).toHaveBeenCalledWith({
      scene: 'listing_author',
      openid: 'fake:author-check',
      text: '余华',
    });
  });
});
