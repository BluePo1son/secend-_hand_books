// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CursorPage } from '../services/types';
import { useCursorList } from './useCursorList';

interface Row {
  id: string;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function useRows(fetchPage: (params: { cursor?: string; limit: number }) => Promise<CursorPage<Row>>) {
  return useCursorList<Row, Record<string, never>>({
    filterKey: 'rows',
    filters: {},
    pages: 1,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage,
    onSessionError: () => false,
    loadErrorMessage: 'load failed',
    loadMoreErrorMessage: 'load more failed',
  });
}

describe('useCursorList invalidation', () => {
  it('releases an invalidated in-flight loadMore so a later page can load', async () => {
    const slowPage = deferred<CursorPage<Row>>();
    const firstPage: CursorPage<Row> = { items: [{ id: 'a1' }], nextCursor: 'cursor-1' };
    const secondPage: CursorPage<Row> = { items: [{ id: 'a2' }], nextCursor: null };
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce(firstPage)
      .mockReturnValueOnce(slowPage.promise)
      .mockResolvedValueOnce(secondPage);

    const { result } = renderHook(() => useRows(fetchPage));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
      expect(result.current.items).toEqual([{ id: 'a1' }]);
    });

    let invalidatedLoad: Promise<number | null> = Promise.resolve(null);
    act(() => {
      invalidatedLoad = result.current.loadMore();
    });
    await waitFor(() => expect(result.current.loadingMore).toBe(true));

    act(() => result.current.invalidate());

    expect(result.current.loadingMore).toBe(false);
    await act(async () => {
      slowPage.resolve({ items: [{ id: 'stale' }], nextCursor: null });
      await invalidatedLoad;
    });
    expect(result.current.items).toEqual([{ id: 'a1' }]);

    let nextLoad: Promise<number | null> = Promise.resolve(null);
    act(() => {
      nextLoad = result.current.loadMore();
    });
    await act(async () => {
      await expect(nextLoad).resolves.toBe(2);
    });
    expect(result.current.items).toEqual([{ id: 'a1' }, { id: 'a2' }]);
    expect(result.current.loadingMore).toBe(false);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('releases an invalidated in-flight refresh so the list can be refreshed again', async () => {
    const slowRefresh = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({ items: [{ id: 'old' }], nextCursor: null })
      .mockReturnValueOnce(slowRefresh.promise)
      .mockResolvedValueOnce({ items: [{ id: 'fresh' }], nextCursor: null });

    const { result } = renderHook(() => useRows(fetchPage));
    await waitFor(() => expect(result.current.items).toEqual([{ id: 'old' }]));

    act(() => result.current.refresh());
    await waitFor(() => {
      expect(fetchPage).toHaveBeenCalledTimes(2);
      expect(result.current.loading).toBe(true);
    });

    act(() => result.current.invalidate());
    expect(result.current.loading).toBe(false);

    await act(async () => {
      slowRefresh.resolve({ items: [{ id: 'stale' }], nextCursor: null });
      await slowRefresh.promise;
    });
    expect(result.current.items).toEqual([]);

    act(() => result.current.refresh());
    await waitFor(() => {
      expect(fetchPage).toHaveBeenCalledTimes(3);
      expect(result.current.loading).toBe(false);
      expect(result.current.items).toEqual([{ id: 'fresh' }]);
    });
  });
});
