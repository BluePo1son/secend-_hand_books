import { runtimeStorage } from '../services/runtime';

export const AUTH_RETURN_TARGET_KEY = 'shuxiang.auth.return-target';

const SAFE_EXACT_PATHS = new Set(['/pages/my-listings/index']);
const SAFE_ID_PATHS = new Set(['/pages/detail/index', '/pages/listing-edit/index']);
const SAFE_QUERY_VALUE = /^[A-Za-z0-9._~%-]+$/;

/** Only internal whitelisted pages with an optional single opaque id are accepted. */
export function sanitizeAuthReturnTarget(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const target = value.trim();
  if (!target || target.length > 512 || target.includes('\\') || target.includes('//')) {
    return null;
  }
  if (target.includes('#') || /\s/.test(target)) {
    return null;
  }
  const queryIndex = target.indexOf('?');
  const path = queryIndex >= 0 ? target.slice(0, queryIndex) : target;
  const query = queryIndex >= 0 ? target.slice(queryIndex + 1) : '';
  if (SAFE_EXACT_PATHS.has(path)) {
    return query ? null : target;
  }
  if (!SAFE_ID_PATHS.has(path) || !query) {
    return null;
  }
  const parts = query.split('&');
  if (parts.length !== 1) {
    return null;
  }
  const [key, rawValue, ...rest] = parts[0].split('=');
  if (key !== 'id' || !rawValue || rest.length > 0 || !SAFE_QUERY_VALUE.test(rawValue)) {
    return null;
  }
  return target;
}

export function buildDetailReturnTarget(id: string): string {
  return `/pages/detail/index?id=${encodeURIComponent(id)}`;
}

export function rememberAuthReturnTarget(target: string): string | null {
  const safe = sanitizeAuthReturnTarget(target);
  if (safe) {
    runtimeStorage.set(AUTH_RETURN_TARGET_KEY, safe);
  }
  return safe;
}

export function consumeAuthReturnTarget(): string | null {
  const raw = runtimeStorage.get(AUTH_RETURN_TARGET_KEY);
  runtimeStorage.remove(AUTH_RETURN_TARGET_KEY);
  return sanitizeAuthReturnTarget(raw);
}

export function clearAuthReturnTarget(): void {
  runtimeStorage.remove(AUTH_RETURN_TARGET_KEY);
}
