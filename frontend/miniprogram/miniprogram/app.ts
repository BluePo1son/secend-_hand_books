import { refreshMessagesTabBadge as refreshForegroundMessageBadge } from './state/message-badge';
import { invalidateMessagesBadgeUpdates } from './utils/tab-badge';

export async function refreshMessageTabBadge(): Promise<void> {
  await refreshForegroundMessageBadge();
}

App({
  onLaunch() {
    // Session summaries and pending UI intents are restored lazily by each guarded page.
  },
  async onShow() {
    await refreshMessageTabBadge();
  },
  onHide() {
    invalidateMessagesBadgeUpdates();
  },
});
