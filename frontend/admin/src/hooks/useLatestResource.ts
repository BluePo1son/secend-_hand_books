import { useCallback, useEffect, useRef, useState } from 'react';
import { formatAdminError } from '../utils/errors';
import { createLatestRequestCoordinator } from '../utils/latest-request';

interface LatestResourceOptions<T> {
  resourceKey: string;
  enabled?: boolean;
  load: () => Promise<T>;
  onSessionError: (error: unknown) => boolean;
  fallbackMessage: string;
}

interface LatestResourceState<T> {
  data: T | null;
  loading: boolean;
  error: string;
}

export interface LatestResource<T> extends LatestResourceState<T> {
  refresh: () => void;
  invalidate: () => void;
  updateData: (updater: (current: T | null) => T | null) => void;
}

/** Owns the latest-request guard for list/detail loaders that do not use a cursor. */
export function useLatestResource<T>({
  resourceKey,
  enabled = true,
  load,
  onSessionError,
  fallbackMessage,
}: LatestResourceOptions<T>): LatestResource<T> {
  const [requests] = useState(createLatestRequestCoordinator);
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<LatestResourceState<T>>({
    data: null,
    loading: enabled,
    error: '',
  });
  const loadRef = useRef(load);
  const sessionRef = useRef(onSessionError);
  loadRef.current = load;
  sessionRef.current = onSessionError;

  const refresh = useCallback(() => {
    requests.invalidate();
    setReloadKey((value) => value + 1);
  }, [requests]);

  const invalidate = useCallback(() => {
    requests.invalidate();
  }, [requests]);

  const updateData = useCallback((updater: (current: T | null) => T | null) => {
    setState((current) => ({
      ...current,
      data: updater(current.data),
      loading: false,
      error: '',
    }));
  }, []);

  useEffect(() => {
    if (!enabled) {
      requests.invalidate();
      setState({ data: null, loading: false, error: '' });
      return;
    }
    let cancelled = false;
    const token = requests.begin();
    setState((current) => ({ ...current, loading: true, error: '' }));
    loadRef
      .current()
      .then((result) => {
        if (cancelled || !requests.isCurrent(token)) {
          return;
        }
        setState({ data: result, loading: false, error: '' });
      })
      .catch((error: unknown) => {
        if (cancelled || !requests.isCurrent(token)) {
          return;
        }
        if (sessionRef.current(error)) {
          setState((current) => ({ ...current, loading: false }));
          return;
        }
        setState({
          data: null,
          loading: false,
          error: formatAdminError(error, fallbackMessage),
        });
      });
    return () => {
      cancelled = true;
      requests.invalidate();
    };
  }, [enabled, fallbackMessage, reloadKey, requests, resourceKey]);

  return { ...state, refresh, invalidate, updateData };
}
