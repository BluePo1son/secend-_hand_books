import type { PublicUser } from '../services/api-client';
import { ApiError } from '../services/api-client';
import { clearPublishIntentForUser } from '../services/idempotency';
import { api, runtimeStorage } from '../services/runtime';
import { clearAuthReturnTarget, consumeAuthReturnTarget } from './auth-return';

export const LOGIN_ROUTE = '/pages/index/index';
export const VERIFICATION_ROUTE = '/pages/verification/index';
export const HOME_ROUTE = '/pages/home/index';

export const sessionState: { user: PublicUser | null } = {
  user: null,
};

export function setSessionUser(user: PublicUser): void {
  const previousUserId = sessionState.user?.id;
  if (previousUserId && previousUserId !== user.id) {
    clearPublishIntentForUser(runtimeStorage, previousUserId);
    clearAuthReturnTarget();
  }
  sessionState.user = user;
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

export function clearSessionState(): void {
  sessionState.user = null;
}

export async function restoreSession(): Promise<PublicUser | null> {
  if (!api.getToken()) {
    sessionState.user = null;
    return null;
  }
  try {
    const user = await api.getMe();
    setSessionUser(user);
    return user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      sessionState.user = null;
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
    sessionState.user = null;
    wx.reLaunch({ url: LOGIN_ROUTE });
    return null;
  }
  try {
    const user = await api.getMe();
    setSessionUser(user);
    if (user.campusVerificationStatus !== 'VERIFIED') {
      wx.redirectTo({ url: VERIFICATION_ROUTE });
      return null;
    }
    return user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      sessionState.user = null;
      wx.reLaunch({ url: LOGIN_ROUTE });
      return null;
    }
    throw error;
  }
}

export async function signOutAndGoLogin(): Promise<void> {
  const userId = sessionState.user?.id;
  clearAuthReturnTarget();
  clearPublishIntentForUser(runtimeStorage, userId);
  try {
    await api.logout();
  } catch {
    // api.logout removes the local bearer token in its own finally block. A network
    // failure must not trap the student in a half-signed-in UI.
  } finally {
    sessionState.user = null;
  }
  wx.reLaunch({ url: LOGIN_ROUTE });
}
