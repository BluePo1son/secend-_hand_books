import { ContentSecurityProvider } from '../integrations/content-security/content-security.port';
import { PrismaService } from '../prisma/prisma.service';
import { ConversationsService } from './conversations.service';

describe('ConversationsService read-only precedence', () => {
  it('returns 409 CONVERSATION_READ_ONLY without calling content safety for a delisted conversation', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ status: 'DELISTED' }]),
      conversationEntry: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const prisma = {
      conversation: {
        findUnique: jest.fn().mockResolvedValue({ id: 'conversation-1', listingId: 'listing-1' }),
      },
      conversationParticipant: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'buyer-1' }),
      },
      conversationEntry: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    } as unknown as PrismaService;
    const contentSecurity: jest.Mocked<ContentSecurityProvider> = {
      checkText: jest.fn().mockRejectedValue(new Error('content provider is down')),
    };
    const service = new ConversationsService(prisma, contentSecurity);

    await expect(
      service.sendText(
        '00000000-0000-4000-8000-000000000001',
        { id: 'buyer-1', openid: 'fake:buyer' },
        { body: '已下架书目不应触发内容检测', clientMessageId: 'message-1' },
      ),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CONVERSATION_READ_ONLY' },
    });

    expect(contentSecurity.checkText).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    // Idempotency lookup must happen before rejecting read-only; only absent duplicate reaches 409.
    expect(tx.conversationEntry.findUnique).toHaveBeenCalledTimes(1);
  });
});
