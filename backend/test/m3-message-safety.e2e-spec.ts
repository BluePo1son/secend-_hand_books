import { ContentSecurityProvider } from '../src/integrations/content-security/content-security.port';
import { ConversationsService } from '../src/conversations/conversations.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('M3 message content-safety fail-closed (PostgreSQL integration)', () => {
  let prisma: PrismaService;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const buyerOpenid = `fake:jest-m3-safety-buyer-${suffix}`;
  const sellerOpenid = `fake:jest-m3-safety-seller-${suffix}`;
  let buyerId = '';
  let sellerId = '';
  let listingId = '';
  let conversationId = '';

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    const seller = await prisma.user.create({
      data: { openid: sellerOpenid, nickname: '安全测试卖家', campusVerificationStatus: 'VERIFIED' },
    });
    const buyer = await prisma.user.create({
      data: { openid: buyerOpenid, nickname: '安全测试买家', campusVerificationStatus: 'VERIFIED' },
    });
    sellerId = seller.id;
    buyerId = buyer.id;
    const listing = await prisma.listing.create({
      data: {
        sellerId,
        category: 'TEXTBOOK',
        title: '内容安全测试书目',
        titleSearch: '内容安全测试书目',
        author: '测试作者',
        originalPriceCents: 5000,
        priceCents: 2000,
        conditionLevel: 'GOOD_70',
        conditionNote: '内容安全测试用书况说明，页面完整无缺页。',
        status: 'ON_SALE',
      },
    });
    listingId = listing.id;
    const conversation = await prisma.conversation.create({
      data: {
        listingId,
        buyerId,
        sellerId,
        participants: {
          create: [
            { userId: buyerId, role: 'BUYER' },
            { userId: sellerId, role: 'SELLER' },
          ],
        },
      },
    });
    conversationId = conversation.id;
  });

  afterAll(async () => {
    await prisma.conversationEntry.deleteMany({ where: { conversationId } });
    await prisma.conversationParticipant.deleteMany({ where: { conversationId } });
    await prisma.conversation.deleteMany({ where: { id: conversationId } });
    await prisma.listing.deleteMany({ where: { id: listingId } });
    await prisma.user.deleteMany({ where: { id: { in: [buyerId, sellerId] } } });
    await prisma.onModuleDestroy();
  });

  it('returns retryable 503 and writes no entry or summary when the provider fails', async () => {
    const failing: ContentSecurityProvider = {
      checkText: jest.fn().mockRejectedValue(new Error('provider unavailable')),
    };
    const service = new ConversationsService(prisma, failing);
    await expect(
      service.sendText(
        conversationId,
        { id: buyerId, openid: buyerOpenid },
        { body: '这条消息在检测故障时不能落库', clientMessageId: 'safety-fail-1' },
      ),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'CONTENT_SECURITY_UNAVAILABLE' },
    });
    expect(await prisma.conversationEntry.count({ where: { conversationId } })).toBe(0);
    const draft = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    expect(draft.lastEntryId).toBeNull();
    expect(draft.lastEntryPreview).toBeNull();
    expect(failing.checkText).toHaveBeenCalledWith({
      scene: 'message',
      openid: buyerOpenid,
      text: '这条消息在检测故障时不能落库',
    });
  });

  it('checks and persists trimmed text after the provider recovers', async () => {
    const healthy: ContentSecurityProvider = { checkText: jest.fn().mockResolvedValue(undefined) };
    const service = new ConversationsService(prisma, healthy);
    const entry = await service.sendText(
      conversationId,
      { id: buyerId, openid: buyerOpenid },
      { body: '  恢复后发送的文本 \n', clientMessageId: 'safety-ok-1' },
    );
    expect(entry).toMatchObject({ kind: 'TEXT', body: '恢复后发送的文本', clientMessageId: 'safety-ok-1' });
    expect(healthy.checkText).toHaveBeenCalledWith({
      scene: 'message',
      openid: buyerOpenid,
      text: '恢复后发送的文本',
    });
    const stored = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    expect(stored.lastEntryId).toBe(BigInt(entry.id));
    expect(stored.lastEntryPreview).toBe('恢复后发送的文本');
  });
});

