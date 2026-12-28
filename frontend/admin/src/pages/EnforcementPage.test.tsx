// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import type { AdminUserDetail, AdminUserItem } from '../services/types';
import { SELLER_ID } from '../test/fixtures';
import { EnforcementPage } from './EnforcementPage';

const apiMocks = vi.hoisted(() => ({
  banUser: vi.fn(),
  unbanUser: vi.fn(),
  getAdminUser: vi.fn(),
  listAdminUsers: vi.fn(),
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

const userDetail = {
  id: SELLER_ID,
  nickname: '卖书同学',
  studentIdMasked: '2023****12',
  status: 'ACTIVE',
  bannedAt: null,
  bannedReason: null,
  campusVerificationStatus: 'VERIFIED',
  verifiedAt: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  counts: {
    listings: 2,
    onSaleListings: 1,
    reportsMade: 0,
    reportsAgainst: 1,
    appealsMade: 0,
    listingsByStatus: {},
    reservationsAsBuyer: 1,
    reservationsAsSeller: 2,
    activeCases: 0,
  },
  verification: null,
  enforcementCases: [],
  appeals: [],
} as unknown as AdminUserDetail;

const userListItem = {
  id: SELLER_ID,
  nickname: '卖书同学',
  studentIdMasked: '2023****12',
  status: 'ACTIVE',
  bannedAt: null,
  bannedReason: null,
  campusVerificationStatus: 'VERIFIED',
  verifiedAt: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  counts: { listings: 2, onSaleListings: 1, reportsMade: 0, reportsAgainst: 1, appealsMade: 0 },
} as AdminUserItem;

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
    apiMocks.getAdminUser.mockReset().mockResolvedValue(userDetail);
    apiMocks.listAdminUsers.mockReset().mockResolvedValue({
      items: [userListItem],
      nextCursor: null,
      total: 1,
    });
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

  it('searches users read-only, selects a target and shows the server-side summary', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '#/enforcement');
    render(<EnforcementHarness />);
    expect(screen.queryByText(/当前版本暂不支持按昵称检索用户/)).not.toBeInTheDocument();
    expect(screen.getByText(/可按昵称、脱敏学号或完整用户 UUID 搜索用户/)).toBeInTheDocument();

    const searchBox = screen.getByLabelText('搜索用户');
    await user.type(searchBox, '同学{enter}');
    await waitFor(() =>
      expect(apiMocks.listAdminUsers).toHaveBeenCalledWith({ q: '同学', limit: 10 }),
    );
    expect(await screen.findByText('2023****12')).toBeInTheDocument();
    expect(apiMocks.banUser).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '设为目标' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/enforcement');
      expect(location.query).toEqual({ id: SELLER_ID, source: 'search' });
    });
    expect(apiMocks.getAdminUser).toHaveBeenCalledWith(SELLER_ID);
    expect(await screen.findByText(/来源：用户管理搜索/)).toBeInTheDocument();
    expect(await screen.findByText('脱敏学号')).toBeInTheDocument();
    expect(screen.getByText('发布书目 / 在售')).toBeInTheDocument();
  });

  it('restores the target summary from the server on a shared deep link without history state', async () => {
    window.history.replaceState(null, '', `#/enforcement?id=${SELLER_ID}&source=search`);
    render(<EnforcementHarness />);
    expect(await screen.findByText('卖书同学')).toBeInTheDocument();
    expect(screen.getByText('2023****12')).toBeInTheDocument();
    expect(screen.getByText('正常')).toBeInTheDocument();
    expect(apiMocks.getAdminUser).toHaveBeenCalledWith(SELLER_ID);
    expect(apiMocks.banUser).not.toHaveBeenCalled();
  });

  it('keeps only the latest user search when a newer query is submitted while the first is in flight', async () => {
    const user = userEvent.setup();
    const otherUser: AdminUserItem = {
      ...userListItem,
      id: '99999999-9999-4999-8999-999999999999',
      nickname: '李同学',
      studentIdMasked: '2024****34',
    };
    let resolveFirst!: (value: { items: AdminUserItem[]; nextCursor: null; total: number }) => void;
    let resolveSecond!: (value: { items: AdminUserItem[]; nextCursor: null; total: number }) => void;
    apiMocks.listAdminUsers
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          }),
      );
    window.history.replaceState(null, '', '#/enforcement');
    render(<EnforcementHarness />);
    const searchBox = screen.getByLabelText('搜索用户');

    await user.type(searchBox, '张{enter}');
    await waitFor(() =>
      expect(apiMocks.listAdminUsers).toHaveBeenNthCalledWith(1, { q: '张', limit: 10 }),
    );
    await user.clear(searchBox);
    await user.type(searchBox, '李{enter}');
    await waitFor(() =>
      expect(apiMocks.listAdminUsers).toHaveBeenNthCalledWith(2, { q: '李', limit: 10 }),
    );

    await act(async () => {
      resolveSecond({ items: [otherUser], nextCursor: null, total: 1 });
      await Promise.resolve();
    });
    expect(await screen.findByText('李同学')).toBeInTheDocument();

    await act(async () => {
      resolveFirst({ items: [userListItem], nextCursor: null, total: 1 });
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByText('卖书同学')).not.toBeInTheDocument());
    expect(screen.getByText('李同学')).toBeInTheDocument();
  });
});
