// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useLatestResource } from './useLatestResource';

it('clears loading and error when authoritative data is supplied after an invalidated refresh', async () => {
  let resolveLoad!: (value: { bookingDays: number }) => void;
  const load = vi.fn(
    () =>
      new Promise<{ bookingDays: number }>((resolve) => {
        resolveLoad = resolve;
      }),
  );
  const { result } = renderHook(() =>
    useLatestResource({
      resourceKey: 'booking-settings',
      load,
      onSessionError: () => false,
      fallbackMessage: 'load failed',
    }),
  );
  expect(result.current.loading).toBe(true);

  act(() => {
    result.current.invalidate();
    result.current.updateData(() => ({ bookingDays: 9 }));
  });

  expect(result.current.data).toEqual({ bookingDays: 9 });
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBe('');
  await act(async () => {
    resolveLoad({ bookingDays: 7 });
    await Promise.resolve();
  });
  expect(result.current.data).toEqual({ bookingDays: 9 });
});
