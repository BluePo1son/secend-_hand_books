import { api } from '../services/runtime';
import {
  applyMessagesTabBadge,
  clearMessagesTabBadge,
  isMessagesBadgeEpochCurrent,
  nextMessagesBadgeEpoch,
} from '../utils/tab-badge';
import { currentSessionGuard, isSessionGuardCurrent, sessionState } from './session';

/**
 * Best-effort GET /conversations?limit=1 with token/user/session-epoch guard.
 * Every call starts a newer badge generation; older or backgrounded responses are ignored.
 */
export async function refreshMessagesTabBadge(): Promise<void> {
  const epoch = nextMessagesBadgeEpoch();
  const guard = currentSessionGuard();
  if (!guard.token) {
    if (isMessagesBadgeEpochCurrent(epoch)) {
      clearMessagesTabBadge();
    }
    return;
  }
  try {
    let user = sessionState.user;
    if (!user) {
      // Cold start: a token exists but no in-memory user summary has been restored yet.
      user = await api.getMe();
      if (!isSessionGuardCurrent(guard) || !isMessagesBadgeEpochCurrent(epoch)) {
        return;
      }
    }
    if (user.campusVerificationStatus !== 'VERIFIED') {
      if (isSessionGuardCurrent(guard) && isMessagesBadgeEpochCurrent(epoch)) {
        clearMessagesTabBadge();
      }
      return;
    }
    const page = await api.listConversations(undefined, 1);
    if (!isSessionGuardCurrent(guard) || !isMessagesBadgeEpochCurrent(epoch)) {
      return;
    }
    applyMessagesTabBadge(page.totalUnread);
  } catch {
    // Foreground badge refresh is optional and must never disrupt the current page.
  }
}
