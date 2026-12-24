// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InviteCodesPage } from './InviteCodesPage';

const apiMocks = vi.hoisted(() => ({
  listInviteCodes: vi.fn(),
  createInviteCode: vi.fn(),
  setInviteCodeEnabled: vi.fn(),
}));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({
    admin: { id: 'admin-1', username: 'admin', role: 'SUPER_ADMIN' },
    handleSessionError: vi.fn(() => false),
  }),
}));

interface ConfirmConfig {
  title?: ReactNode;
  content?: ReactNode;
  onOk?: (...args: unknown[]) => unknown;
}

const invite = {
  id: '99999999-9999-4999-8999-999999999999',
  batchLabel: 'E2E 邀请码批次',
  expiresAt: '2027-01-01T00:00:00.000Z',
  maxUses: 30,
  usedCount: 1,
  enabled: true,
  createdAt: '2026-12-24T00:00:00.000Z',
};

describe('InviteCodesPage toggle confirmation', () => {
  let pendingConfirm: ConfirmConfig | undefined;

  beforeEach(() => {
    apiMocks.listInviteCodes.mockReset().mockResolvedValue({ items: [invite] });
    apiMocks.setInviteCodeEnabled.mockReset().mockResolvedValue({ ...invite, enabled: false });
    pendingConfirm = undefined;
    vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('requires confirmation before disabling an invite batch and updates from the real response', async () => {
    const user = userEvent.setup();
    render(<InviteCodesPage />);
    expect(await screen.findByText('E2E 邀请码批次')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /停\s*用/ }));
    expect(pendingConfirm?.title).toBe('确认停用该邀请码？');
    expect(apiMocks.setInviteCodeEnabled).not.toHaveBeenCalled();
    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    await waitFor(() => expect(apiMocks.setInviteCodeEnabled).toHaveBeenCalledWith(invite.id, false));
    expect(await screen.findByText(/已停用批次「E2E 邀请码批次」/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新启用' })).toBeInTheDocument();
  });
});
