import type { PublicUser } from '../services/api-client';
import { ApiError } from '../services/api-client';
import { clearPublishIntentForUser } from '../services/idempotency';
import { clearReservationIntentForUser } from '../services/reservation-idempotency';
import { clearReportIntentForUser } from '../services/report-idempotency';
import { api, runtimeStorage } from '../services/runtime';
import { clearMessagesTabBadge } from '../utils/tab-badge';
import { clearAuthReturnTarget, consumeAuthReturnTarget } from './auth-return';
import { clearConversationCache } from './conversation-cache';

export const LOGIN_ROUTE = '/pages/index/index';
export const VERIFICATION_ROUTE = '/pages/verification/index';
export const HOME_ROUTE = '/pages/home/index';

export const sessionState: { user: PublicUser | null } = {
  user: null,
};

export interface SessionGuard {
  epoch: number;
  token: string | null;
  userId: string | null;
}

let sessionEpoch = 0;
let trackedToken: string | null = null;
let trackedUserId: string | null = null;

function syncSessionIdentity(): void {
  const token = api.getToken();
  const userId = sessionState.user?.id ?? null;
  if (token !== trackedToken || userId !== trackedUserId) {
    sessionEpoch += 1;
    trackedToken = token;
    trackedUserId = userId;
  }
}

/** Snapshot of the current token + user + login/logout generation. */
export function currentSessionGuard(): SessionGuard {
  syncSessionIdentity();
  return { epoch: sessionEpoch, token: trackedToken, userId: trackedUserId };
}

export function isSessionGuardCurrent(guard: SessionGuard): boolean {
  syncSessionIdentity();
  return (
    guard.epoch === sessionEpoch &&
    guard.token === trackedToken &&
    guard.userId === trackedUserId
  );
}

/** Immediately invalidates responses started before a logout/teardown begins. */
export function invalidateSessionGeneration(): void {
  sessionEpoch += 1;
  trackedToken = api.getToken();
  trackedUserId = sessionState.user?.id ?? null;
}

export function setSessionUser(user: PublicUser): void {
  const previousUserId = sessionState.user?.id;
  if (previousUserId !== user.id) {
    clearConversationCache();
    clearMessagesTabBadge();
  }
  if (previousUserId && previousUserId !== user.id) {
    clearPublishIntentForUser(runtimeStorage, previousUserId);
    clearReservationIntentForUser(runtimeStorage, previousUserId);
    clearReportIntentForUser(runtimeStorage, previousUserId);
    clearAuthReturnTarget();
  }
  sessionState.user = user;
  syncSessionIdentity();
}

/** Complete login/verification routing; a verified user consumes a safe pending deep link once. */
export function postAuthUrlFor(user: PublicUser | null): string {
  if (!user) {
    return LOGIN_ROUTE;
  }
  if (user.campusVerificationStatus !== 'VERIFIED') {
    return VERIFICATION_ROUTE;
  }
  return consumeAuthReturnTarget() ?? HOME_ROUTE;
}

export function clearSessionState(forceBadgeClear = false): void {
  const previousUserId = sessionState.user?.id;
  const hadSession =
    forceBadgeClear || sessionState.user !== null || api.getToken() !== null;
  sessionState.user = null;
  syncSessionIdentity();
  if (previousUserId) {
    // Automatic 401 invalidation must clear the same pending intents as an explicit logout.
    clearPublishIntentForUser(runtimeStorage, previousUserId);
    clearReservationIntentForUser(runtimeStorage, previousUserId);
    clearReportIntentForUser(runtimeStorage, previousUserId);
  }
  clearConversationCache();
  if (hadSession) {
    clearMessagesTabBadge();
  }
}

export async function restoreSession(): Promise<PublicUser | null> {
  if (!api.getToken()) {
    clearSessionState();
    return null;
  }
  const requestGuard = currentSessionGuard();
  try {
    const user = await api.getMe();
    if (!isSessionGuardCurrent(requestGuard)) {
      return null;
    }
    setSessionUser(user);
    return user;
  } catch (error) {
    const authInvalidated = error instanceof ApiError && error.status === 401;
    if (authInvalidated) {
      if (!isSessionGuardCurrent(requestGuard) && !error.tokenInvalidated) {
        return null;
      }
      clearSessionState(true);
      throw error;
    }
    if (!isSessionGuardCurrent(requestGuard)) {
      return null;
    }
    throw error;
  }
}

/**
 * Page-level guard for student business pages. The backend remains the authority for
 * every read/write; this only routes the user before rendering protected content.
 */
export async function guardVerifiedPage(): Promise<PublicUser | null> {
  if (!api.getToken()) {
    clearSessionState();
    wx.reLaunch({ url: LOGIN_ROUTE });
    return null;
  }
  const requestGuard = currentSessionGuard();
  try {
    const user = await api.getMe();
    if (!isSessionGuardCurrent(requestGuard)) {
      return null;
    }
    setSessionUser(user);
    if (user.campusVerificationStatus !== 'VERIFIED') {
      clearConversationCache();
      clearMessagesTabBadge();
      wx.redirectTo({ url: VERIFICATION_ROUTE });
      return null;
    }
    return user;
  } catch (error) {
    const authInvalidated = error instanceof ApiError && error.status === 401;
    if (authInvalidated) {
      if (!isSessionGuardCurrent(requestGuard) && !error.tokenInvalidated) {
        return null;
      }
      clearSessionState(true);
      wx.reLaunch({ url: LOGIN_ROUTE });
      return null;
    }
    if (!isSessionGuardCurrent(requestGuard)) {
      return null;
    }
    throw error;
  }
}

export async function signOutAndGoLogin(): Promise<void> {
  const userId = sessionState.user?.id;
  invalidateSessionGeneration();
  clearAuthReturnTarget();
  clearPublishIntentForUser(runtimeStorage, userId);
  clearReservationIntentForUser(runtimeStorage, userId);
  clearReportIntentForUser(runtimeStorage, userId);
  clearConversationCache();
  clearMessagesTabBadge();
  try {
    await api.logout();
  } catch {
    // api.logout removes the local bearer token in its own finally block. A network
    // failure must not trap the student in a half-signed-in UI.
  } finally {
    clearSessionState(true);
  }
  wx.reLaunch({ url: LOGIN_ROUTE });
}
