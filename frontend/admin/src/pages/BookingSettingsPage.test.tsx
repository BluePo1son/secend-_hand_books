// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookingSettings } from '../services/types';
import { BookingSettingsPage } from './BookingSettingsPage';

const apiMocks = vi.hoisted(() => ({
  getBookingSettings: vi.fn(),
  updateBookingSettings: vi.fn(),
}));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({ handleSessionError: vi.fn(() => false) }),
}));

const settings: BookingSettings = {
  bookingDays: 7,
  slotMinutes: 30,
  dayStart: '08:00',
  dayEnd: '22:00',
  pendingTtlHours: 24,
};

interface ConfirmConfig {
  title?: ReactNode;
  content?: ReactNode;
  onOk?: (...args: unknown[]) => unknown;
}

describe('BookingSettingsPage high-risk config confirmation', () => {
  let pendingConfirm: ConfirmConfig | undefined;

  beforeEach(() => {
    apiMocks.getBookingSettings.mockReset().mockResolvedValue({ ...settings });
    apiMocks.updateBookingSettings.mockReset().mockImplementation(async (input: BookingSettings) => ({ ...input }));
    pendingConfirm = undefined;
    vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('does not send a request or confirm when nothing changed, and confirms a changed config with before/after context', async () => {
    const user = userEvent.setup();
    render(<BookingSettingsPage />);
    const dayStart = await screen.findByLabelText(/每日开始时间/);
    expect(dayStart).toHaveValue('08:00');

    await user.click(screen.getByRole('button', { name: '保存预约设置' }));
    expect(screen.getByText('配置没有变化，无需保存。')).toBeInTheDocument();
    expect(Modal.confirm).not.toHaveBeenCalled();
    expect(apiMocks.updateBookingSettings).not.toHaveBeenCalled();

    await user.clear(dayStart);
    await user.type(dayStart, '09:00');
    await user.click(screen.getByRole('button', { name: '保存预约设置' }));
    expect(pendingConfirm?.title).toBe('确认保存预约设置？');
    expect(apiMocks.updateBookingSettings).not.toHaveBeenCalled();
    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    await waitFor(() =>
      expect(apiMocks.updateBookingSettings).toHaveBeenCalledWith({
        bookingDays: 7,
        slotMinutes: 30,
        dayStart: '09:00',
        dayEnd: '22:00',
        pendingTtlHours: 24,
      }),
    );
    expect(await screen.findByText(/预约设置已保存/)).toBeInTheDocument();
  });

  it('disables reload while saving and leaves the saved form visible after the update completes', async () => {
    const user = userEvent.setup();
    let resolveUpdate!: (value: BookingSettings) => void;
    apiMocks.updateBookingSettings.mockReturnValueOnce(
      new Promise<BookingSettings>((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    render(<BookingSettingsPage />);
    const dayStart = await screen.findByLabelText(/每日开始时间/);
    await user.clear(dayStart);
    await user.type(dayStart, '09:00');
    await user.click(screen.getByRole('button', { name: '保存预约设置' }));

    let saving: Promise<unknown> | undefined;
    act(() => {
      saving = pendingConfirm?.onOk?.() as Promise<unknown>;
    });
    await waitFor(() => expect(apiMocks.updateBookingSettings).toHaveBeenCalledTimes(1));

    expect(screen.getByRole('button', { name: /^(?:loading )?重新读取$/ })).toBeDisabled();
    await act(async () => {
      resolveUpdate({ ...settings, dayStart: '09:00' });
      await saving;
    });
    expect(await screen.findByText(/预约设置已保存/)).toBeInTheDocument();
    expect(screen.getByLabelText(/每日开始时间/)).toHaveValue('09:00');
    expect(screen.getByRole('button', { name: /^(?:loading )?重新读取$/ })).toBeEnabled();
  });

  it('hides the stale editable form after reload fails and never pretends a stale form can be saved', async () => {
    const user = userEvent.setup();
    render(<BookingSettingsPage />);
    expect(await screen.findByLabelText(/每日开始时间/)).toHaveValue('08:00');
    apiMocks.getBookingSettings.mockRejectedValueOnce(new Error('network down'));

    await user.click(screen.getByRole('button', { name: /^(?:loading )?重新读取$/ }));
    expect(await screen.findByText('预约设置加载失败，请稍后重试')).toBeInTheDocument();
    await waitFor(() => {
      expect(apiMocks.getBookingSettings).toHaveBeenCalledTimes(2);
      expect(screen.queryByLabelText(/每日开始时间/)).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: '保存预约设置' })).not.toBeInTheDocument();
    expect(apiMocks.updateBookingSettings).not.toHaveBeenCalled();
  });
});
