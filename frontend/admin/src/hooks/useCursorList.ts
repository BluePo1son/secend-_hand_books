import { useCallback, useEffect, useRef, useState } from 'react';
import type { CursorPage } from '../services/types';
import { formatAdminError } from '../utils/errors';
import { createLatestRequestCoordinator } from '../utils/latest-request';

type CursorFilters = object;

interface CursorListOptions<T, F extends CursorFilters> {
  filterKey: string;
  filters: F;
  pages: number;
  pageSize: number;
  getKey: (item: T) => string;
  fetchPage: (params: F & { cursor?: string; limit: number }) => Promise<CursorPage<T> & { total?: number }>;
  onSessionError: (error: unknown) => boolean;
  loadErrorMessage: string;
  loadMoreErrorMessage: string;
}

interface CursorListState<T> {
  items: T[];
  nextCursor: string | null;
  total: number | null;
  loadedPages: number;
  loading: boolean;
  loadingMore: boolean;
  loadError: string;
  loadMoreError: string;
}

export interface CursorList<T> extends CursorListState<T> {
  refresh: () => void;
  invalidate: () => void;
  loadMore: () => Promise<number | null>;
}

function mergeUnique<T>(
  current: readonly T[],
  incoming: readonly T[],
  getKey: (item: T) => string,
): T[] {
  const seen = new Set(current.map(getKey));
  const additions = incoming.filter((item) => {
    const key = getKey(item);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  return additions.length ? [...current, ...additions] : [...current];
}

/**
 * Restores a cursor list from URL pages count, guards all responses against stale
 * filters/refreshes, and appends subsequent pages without refetching earlier ones.
 */
export function useCursorList<T, F extends CursorFilters>({
  filterKey,
  filters,
  pages,
  pageSize,
  getKey,
  fetchPage,
  onSessionError,
  loadErrorMessage,
  loadMoreErrorMessage,
}: CursorListOptions<T, F>): CursorList<T> {
  const [requests] = useState(createLatestRequestCoordinator);
  const [reloadKey, setReloadKey] = useState(0);
  const [items, setItems] = useState<T[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loadMoreError, setLoadMoreError] = useState('');
  const [loadedPages, setLoadedPages] = useState(0);

  const filtersRef = useRef(filters);
  const fetchPageRef = useRef(fetchPage);
  const getKeyRef = useRef(getKey);
  const sessionRef = useRef(onSessionError);
  const pageSizeRef = useRef(pageSize);
  const nextCursorRef = useRef<string | null>(null);
  const loadedPagesRef = useRef(0);
  const busyRef = useRef(false);
  const forceReloadRef = useRef(false);
  const lastFilterKeyRef = useRef<string | null>(null);
  filtersRef.current = filters;
  fetchPageRef.current = fetchPage;
  getKeyRef.current = getKey;
  sessionRef.current = onSessionError;
  pageSizeRef.current = pageSize;

  const setCursor = useCallback((value: string | null) => {
    nextCursorRef.current = value;
    setNextCursor(value);
  }, []);

  const refresh = useCallback(() => {
    forceReloadRef.current = true;
    requests.invalidate();
    setReloadKey((value) => value + 1);
  }, [requests]);

  const invalidate = useCallback(() => {
    requests.invalidate();
    busyRef.current = false;
    setLoading(false);
    setLoadingMore(false);
  }, [requests]);

  useEffect(() => {
    const filterChanged = lastFilterKeyRef.current !== filterKey;
    const forced = forceReloadRef.current;
    forceReloadRef.current = false;
    if (!filterChanged && !forced && loadedPagesRef.current === pages) {
      return;
    }
    const reset =
      forced || filterChanged || loadedPagesRef.current === 0 || pages < loadedPagesRef.current;
    lastFilterKeyRef.current = filterKey;
    let cancelled = false;
    const runToken = requests.begin();
    let currentLoaded = reset ? 0 : loadedPagesRef.current;
    let cursor = reset ? undefined : (nextCursorRef.current ?? undefined);
    let loaded: T[] = [];
    const append = !reset;

    if (reset) {
      busyRef.current = false;
      loadedPagesRef.current = 0;
      setItems([]);
      setCursor(null);
      setTotal(null);
      setLoadingMore(false);
      setLoadedPages(0);
      setLoadMoreError('');
    }
    setLoading(true);
    setLoadError('');

    const run = async () => {
      try {
        while (currentLoaded < pages) {
          if (currentLoaded > 0 && !cursor) {
            break;
          }
          const page = await fetchPageRef.current({
            ...filtersRef.current,
            ...(cursor ? { cursor } : {}),
            limit: pageSizeRef.current,
          });
          if (cancelled || !requests.isCurrent(runToken)) {
            return;
          }
          loaded = mergeUnique(loaded, page.items, getKeyRef.current);
          if (typeof page.total === 'number') {
            setTotal(page.total);
          }
          cursor = page.nextCursor ?? undefined;
          currentLoaded += 1;
        }
        if (cancelled || !requests.isCurrent(runToken)) {
          return;
        }
        loadedPagesRef.current = currentLoaded;
        setLoadedPages(currentLoaded);
        setItems((previous) =>
          append ? mergeUnique(previous, loaded, getKeyRef.current) : loaded,
        );
        setCursor(currentLoaded > 0 ? (cursor ?? null) : null);
        setLoading(false);
      } catch (error: unknown) {
        if (cancelled || !requests.isCurrent(runToken)) {
          return;
        }
        if (sessionRef.current(error)) {
          setLoading(false);
          return;
        }
        setLoading(false);
        if (reset) {
          loadedPagesRef.current = 0;
          setLoadedPages(0);
          setItems([]);
          setCursor(null);
          setTotal(null);
        }
        setLoadError(formatAdminError(error, loadErrorMessage));
      }
    };

    void run();
    return () => {
      cancelled = true;
      requests.invalidate();
    };
  }, [
    filterKey,
    loadErrorMessage,
    pages,
    reloadKey,
    requests,
    setCursor,
  ]);

  const loadMore = useCallback(async (): Promise<number | null> => {
    if (busyRef.current || loading) {
      return null;
    }
    const cursor = nextCursorRef.current;
    if (!cursor) {
      return null;
    }
    busyRef.current = true;
    setLoadingMore(true);
    setLoadMoreError('');
    const token = requests.begin();
    try {
      const page = await fetchPageRef.current({
        ...filtersRef.current,
        cursor,
        limit: pageSizeRef.current,
      });
      if (!requests.isCurrent(token)) {
        return null;
      }
      setItems((previous) => mergeUnique(previous, page.items, getKeyRef.current));
      if (typeof page.total === 'number') {
        setTotal(page.total);
      }
      setCursor(page.nextCursor ?? null);
      loadedPagesRef.current += 1;
      setLoadedPages(loadedPagesRef.current);
      return loadedPagesRef.current;
    } catch (error: unknown) {
      if (!requests.isCurrent(token)) {
        return null;
      }
      if (!sessionRef.current(error)) {
        setLoadMoreError(formatAdminError(error, loadMoreErrorMessage));
      }
      return null;
    } finally {
      if (requests.isCurrent(token)) {
        busyRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [loadMoreErrorMessage, loading, requests, setCursor]);

  return {
    items,
    nextCursor,
    total,
    loadedPages,
    loading,
    loadingMore,
    loadError,
    loadMoreError,
    refresh,
    invalidate,
    loadMore,
  };
}
