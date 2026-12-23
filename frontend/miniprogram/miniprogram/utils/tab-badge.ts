export const MESSAGES_TAB_INDEX = 2;

let badgeUpdateEpoch = 0;

export function nextMessagesBadgeEpoch(): number {
  badgeUpdateEpoch += 1;
  return badgeUpdateEpoch;
}

export function invalidateMessagesBadgeUpdates(): void {
  badgeUpdateEpoch += 1;
}

export function isMessagesBadgeEpochCurrent(epoch: number): boolean {
  return epoch === badgeUpdateEpoch;
}

export function unreadBadgeText(totalUnread: number): string {
  const count = Number.isFinite(totalUnread) ? Math.max(0, Math.floor(totalUnread)) : 0;
  return count > 99 ? '99+' : String(count);
}

export function applyMessagesTabBadge(totalUnread: number): void {
  badgeUpdateEpoch += 1;
  const count = Number.isFinite(totalUnread) ? Math.max(0, Math.floor(totalUnread)) : 0;
  if (typeof wx === 'undefined') {
    return;
  }
  try {
    if (count > 0 && typeof wx.setTabBarBadge === 'function') {
      wx.setTabBarBadge({
        index: MESSAGES_TAB_INDEX,
        text: unreadBadgeText(count),
        fail: () => undefined,
      });
    } else if (count === 0 && typeof wx.removeTabBarBadge === 'function') {
      wx.removeTabBarBadge({ index: MESSAGES_TAB_INDEX, fail: () => undefined });
    }
  } catch {
    // Badge updates are best-effort UI; message data must never fail because of them.
  }
}

export function clearMessagesTabBadge(): void {
  badgeUpdateEpoch += 1;
  if (typeof wx === 'undefined') {
    return;
  }
  try {
    if (typeof wx.removeTabBarBadge === 'function') {
      wx.removeTabBarBadge({ index: MESSAGES_TAB_INDEX, fail: () => undefined });
    }
  } catch {
    // Best-effort cleanup.
  }
}
