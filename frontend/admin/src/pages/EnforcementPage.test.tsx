// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHashLocation } from '../router';
import { SELLER_ID } from '../test/fixtures';
import { EnforcementPage } from './EnforcementPage';

const apiMocks = vi.hoisted(() => ({
  banUser: vi.fn(),
  unbanUser: vi.fn(),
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

function EnforcementHarness() {
  const { query } = useHashLocation();
  return <EnforcementPage query={query} />;
}

describe('EnforcementPage URL target and ban confirmation', () => {
  let pendingConfirm: ConfirmConfig | undefined;

  beforeEach(() => {
    window.history.replaceState(
      { governanceTarget: { id: SELLER_ID, nickname: '卖书同学', status: 'ACTIVE', source: '举报目标用户' } },
      '',
      `#/enforcement?id=${SELLER_ID}&source=report-user`,
    );
    apiMocks.banUser.mockReset().mockResolvedValue({
      user: { id: SELLER_ID, nickname: '卖书同学', status: 'BANNED' },
      alreadyBanned: false,
      affectedCases: [{ caseType: 'FORCE_DELIST' }],
      affectedListingIds: ['33333333-3333-4333-8333-333333333333'],
    });
    apiMocks.unbanUser.mockReset();
    pendingConfirm = undefined;
    vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('shows a final confirmation after the ban form and only calls the API on confirm', async () => {
    const user = userEvent.setup();
    render(<EnforcementHarness />);
    expect(screen.getByText('卖书同学')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(SELLER_ID))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '封禁账号…' }));
    await user.type(await screen.findByLabelText(/具体原因/), '  多次诈骗  ');
    await user.type(screen.getByLabelText(/规则依据/), ' 禁止诈骗  ');
    await user.click(screen.getByRole('button', { name: '封禁账号' }));

    expect(pendingConfirm?.title).toBe('确认封禁该账号？');
    expect(apiMocks.banUser).not.toHaveBeenCalled();
    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    await waitFor(() =>
      expect(apiMocks.banUser).toHaveBeenCalledWith(SELLER_ID, {
        reasonCode: 'FRAUD',
        reasonDetail: '多次诈骗',
        ruleBasis: '禁止诈骗',
        evidenceRefs: [],
      }),
    );
    expect(await screen.findByText(/已封禁账号 卖书同学/)).toBeInTheDocument();
    expect(window.location.hash).toContain(`id=${SELLER_ID}`);
    expect(window.location.hash).not.toContain('卖书同学');
  });
});
