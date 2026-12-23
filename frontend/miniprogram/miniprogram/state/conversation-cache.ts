import type { ConversationView } from '../services/api';

const cache = new Map<string, Map<string, ConversationView>>();

export function rememberConversation(ownerId: string, conversation: ConversationView): void {
  let owned = cache.get(ownerId);
  if (!owned) {
    owned = new Map<string, ConversationView>();
    cache.set(ownerId, owned);
  }
  owned.set(conversation.id, conversation);
}

export function getRememberedConversation(
  ownerId: string,
  conversationId: string,
): ConversationView | null {
  return cache.get(ownerId)?.get(conversationId) ?? null;
}

export function clearConversationCache(ownerId?: string): void {
  if (ownerId) {
    cache.delete(ownerId);
  } else {
    cache.clear();
  }
}
