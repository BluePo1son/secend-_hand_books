// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocationsPage } from './LocationsPage';

const apiMocks = vi.hoisted(() => ({
  listLocations: vi.fn(),
  createLocation: vi.fn(),
  updateLocation: vi.fn(),
}));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({
    admin: { id: 'ops-1', username: 'operator', role: 'OPERATOR' },
    handleSessionError: vi.fn(() => false),
  }),
}));

interface ConfirmConfig {
  title?: ReactNode;
  content?: ReactNode;
  onOk?: (...args: unknown[]) => unknown;
}

const location = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: '图书馆门口',
  enabled: true,
  sortOrder: 1,
};

describe('LocationsPage toggle confirmation', () => {
  let pendingConfirm: ConfirmConfig | undefined;

  beforeEach(() => {
    apiMocks.listLocations.mockReset().mockResolvedValue({ items: [location] });
    apiMocks.updateLocation.mockReset().mockResolvedValue({ ...location, enabled: false });
    pendingConfirm = undefined;
    vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('requires confirmation before disabling a booking location and updates the row', async () => {
    const user = userEvent.setup();
    render(<LocationsPage />);
    expect(await screen.findByText('图书馆门口')).toBeInTheDocument();
    expect(screen.getByText('启用项会出现在学生端可预约地点中')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /停\s*用/ }));
    expect(pendingConfirm?.title).toBe('确认停用该预约地点？');
    expect(apiMocks.updateLocation).not.toHaveBeenCalled();
    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    await waitFor(() => expect(apiMocks.updateLocation).toHaveBeenCalledWith(location.id, { enabled: false }));
    expect(await screen.findByText(/已停用地点「图书馆门口」/)).toBeInTheDocument();
    expect(screen.getByText('停用项不会下发给学生')).toBeInTheDocument();
  });
});
