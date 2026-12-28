// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import type { AdminUserDetail, AdminUserItem } from '../services/types';
import { UsersPage } from './UsersPage';

const apiMocks = vi.hoisted(() => ({
  listAdminUsers: vi.fn(),
  getAdminUser: vi.fn(),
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

const USER_ID = '44444444-4444-4444-8444-444444444444';

const userItem: AdminUserItem = {
  id: USER_ID,
  nickname: '卖书同学',
  studentIdMasked: '2023****12',
  status: 'BANNED',
  bannedAt: '2026-12-20T02:00:00.000Z',
  bannedReason: '多次诈骗',
  campusVerificationStatus: 'VERIFIED',
  verifiedAt: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-12-20T02:00:00.000Z',
  counts: { listings: 2, onSaleListings: 0, reportsMade: 0, reportsAgainst: 1, appealsMade: 1 },
};

const userDetail: AdminUserDetail = {
  ...userItem,
  verification: {
    id: '99999999-9999-4999-8999-999999999999',
    method: 'ROSTER',
    status: 'VERIFIED',
    submittedAt: '2026-11-20T00:00:00.000Z',
    reviewedAt: '2026-11-21T00:00:00.000Z',
    decisionReason: null,
  },
  counts: {
    ...userItem.counts,
    listingsByStatus: {
      ON_SALE: 0,
      RESERVATION_PENDING: 0,
      RESERVED: 0,
      SOLD: 1,
      DELISTED: 1,
      FORCE_DELISTED: 0,
      REMOVED: 0,
    },
    reservationsAsBuyer: 1,
    reservationsAsSeller: 2,
    activeCases: 1,
  },
  enforcementCases: [
    {
      id: '66666666-6666-4666-8666-666666666666',
      listingId: '33333333-3333-4333-8333-333333333333',
      listingTitle: '高等数学（第七版）上册',
      caseType: 'FORCE_DELIST',
      status: 'ACTIVE',
      reasonCode: 'FRAUD',
      createdAt: '2026-12-20T02:00:00.000Z',
      revokedAt: null,
      restorationStatus: null,
    },
  ],
  appeals: [],
};

function UsersHarness() {
  const { query } = useHashLocation();
  return <UsersPage query={query} />;
}

describe('UsersPage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/users');
    apiMocks.listAdminUsers.mockReset().mockResolvedValue({
      items: [userItem],
      nextCursor: null,
      total: 1,
    });
    apiMocks.getAdminUser.mockReset().mockResolvedValue(userDetail);
  });

  it('applies URL filters, shows meta.total and loads the next cursor page with pages=2', async () => {
    const user = userEvent.setup();
    apiMocks.listAdminUsers.mockImplementation(
      async ({ cursor }: { cursor?: string }) =>
        cursor
          ? {
              items: [{ ...userItem, id: '55555555-5555-4555-8555-555555555555', nickname: '另一位同学' }],
              nextCursor: null,
              total: 2,
            }
          : { items: [userItem], nextCursor: 'cursor-1', total: 2 },
    );
    window.history.replaceState(null, '', '#/users?q=%E5%90%8C%E5%AD%A6&status=BANNED');
    render(<UsersHarness />);
    expect(await screen.findByText('卖书同学')).toBeInTheDocument();
    expect(apiMocks.listAdminUsers).toHaveBeenNthCalledWith(1, {
      q: '同学',
      status: 'BANNED',
      limit: 20,
    });
    expect(screen.getByText(/共 2 位用户/)).toBeInTheDocument();
    expect(screen.getByText('多次诈骗')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '加载更多' }));
    expect(await screen.findByText('另一位同学')).toBeInTheDocument();
    expect(apiMocks.listAdminUsers).toHaveBeenNthCalledWith(2, {
      q: '同学',
      status: 'BANNED',
      cursor: 'cursor-1',
      limit: 20,
    });
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/users');
      expect(location.query).toEqual({ pages: '2', q: '同学', status: 'BANNED' });
    });
  });

  it('writes the search keyword to the URL and clears pages', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '#/users?pages=2');
    render(<UsersHarness />);
    expect(await screen.findByText('卖书同学')).toBeInTheDocument();
    const searchBox = screen.getByLabelText('搜索用户');
    await user.type(searchBox, '同学{enter}');
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/users');
      expect(location.query).toEqual({ q: '同学' });
    });
  });

  it('renders the read-only detail without statement text and links to account governance', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      '',
      `#/users?id=${USER_ID}&q=%E5%90%8C%E5%AD%A6&status=BANNED`,
    );
    const view = render(<UsersHarness />);
    expect(await screen.findByText('基本信息')).toBeInTheDocument();
    expect(apiMocks.getAdminUser).toHaveBeenCalledWith(USER_ID);
    expect(screen.getByText('2023****12')).toBeInTheDocument();
    expect(screen.getByText('多次诈骗')).toBeInTheDocument();
    expect(screen.getByText(/学号名册/)).toBeInTheDocument();
    expect(screen.queryByText(/statement/i)).not.toBeInTheDocument();
    expect(screen.getByText('统计摘要')).toBeInTheDocument();
    expect(screen.getByText('处置记录（最近 20 条）')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '前往账号治理' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/enforcement');
      expect(location.query).toEqual({ id: USER_ID, source: 'search' });
    });
    view.unmount();

    window.history.replaceState(
      null,
      '',
      `#/users?id=${USER_ID}&q=%E5%90%8C%E5%AD%A6&status=BANNED`,
    );
    render(<UsersHarness />);
    await user.click(await screen.findByRole('button', { name: '返回用户列表' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/users');
      expect(location.query).toEqual({ q: '同学', status: 'BANNED' });
    });
  });

  it('preserves pages when opening a user detail and returning to the list', async () => {
    const user = userEvent.setup();
    apiMocks.listAdminUsers.mockImplementation(
      async ({ cursor }: { cursor?: string }) =>
        cursor
          ? {
              items: [{ ...userItem, id: '55555555-5555-4555-8555-555555555555', nickname: '另一位同学' }],
              nextCursor: null,
              total: 2,
            }
          : { items: [userItem], nextCursor: 'cursor-1', total: 2 },
    );
    window.history.replaceState(null, '', '#/users?q=%E5%90%8C%E5%AD%A6&status=BANNED&pages=2');
    render(<UsersHarness />);
    expect(await screen.findByText('另一位同学')).toBeInTheDocument();
    expect(await screen.findAllByRole('button', { name: '查看详情' })).toHaveLength(2);

    await user.click(screen.getAllByRole('button', { name: '查看详情' })[0]);
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/users');
      expect(location.query).toEqual({
        q: '同学',
        status: 'BANNED',
        pages: '2',
        id: USER_ID,
      });
    });
    expect(await screen.findByText('基本信息')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回用户列表' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/users');
      expect(location.query).toEqual({ q: '同学', status: 'BANNED', pages: '2' });
    });
    expect(await screen.findByText('另一位同学')).toBeInTheDocument();
  });
});
