// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { LISTING_ID, SELLER_ID } from '../test/fixtures';
import type { AdminListingDetail, AdminListingItem } from '../services/types';
import { ListingsPage } from './ListingsPage';

const apiMocks = vi.hoisted(() => ({
  listAdminListings: vi.fn(),
  getAdminListing: vi.fn(),
}));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({
    admin: { id: 'admin-1', username: 'admin', role: 'OPERATOR' },
    handleSessionError: vi.fn(() => false),
  }),
}));

const listingItem: AdminListingItem = {
  id: LISTING_ID,
  title: '高等数学（第七版）上册',
  category: 'TEXTBOOK',
  conditionLevel: 'GOOD_70',
  originalPriceCents: 5800,
  priceCents: 2800,
  status: 'ON_SALE',
  coverSource: 'SELLER',
  coverImageUrl: '/uploads/listings/seller/a.jpg',
  imageCount: 1,
  seller: {
    id: SELLER_ID,
    nickname: '卖书同学',
    status: 'ACTIVE',
    campusVerificationStatus: 'VERIFIED',
  },
  latestActiveCase: null,
  activeReservation: null,
  openReportCount: 1,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
  firstPublishedAt: '2026-12-20T00:00:00.000Z',
};

const listingDetail: AdminListingDetail = {
  ...listingItem,
  conditionNote: '书角有轻微磨损，无笔记',
  images: ['/uploads/listings/seller/a.jpg'],
  cases: [
    {
      id: '66666666-6666-4666-8666-666666666666',
      caseType: 'FORCE_DELIST',
      status: 'REVOKED',
      reasonCode: 'FALSE_INFO',
      reasonDetail: '描述与实物不符',
      ruleBasis: '规则依据',
      evidenceRefs: [],
      previousListingStatus: 'ON_SALE',
      createdByAdminId: '77777777-7777-4777-8777-777777777777',
      createdAt: '2026-12-20T03:00:00.000Z',
      revokedByAdminId: null,
      revokedAt: '2026-12-21T03:00:00.000Z',
      restorationStatus: 'ON_SALE',
    },
  ],
  reservations: [
    {
      id: '88888888-8888-4888-8888-888888888888',
      status: 'COMPLETED',
      buyer: { id: '55555555-5555-4555-8555-555555555555', nickname: '买书同学' },
      slotStart: '2026-12-22T02:00:00.000Z',
      slotEnd: '2026-12-22T02:30:00.000Z',
      locationNameSnapshot: '图书馆门口',
      createdAt: '2026-12-21T01:00:00.000Z',
      confirmationDeadline: '2026-12-21T13:00:00.000Z',
      completedAt: '2026-12-22T02:10:00.000Z',
      cancelledAt: null,
      cancelledBy: null,
    },
  ],
  reports: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      reasonCode: 'FRAUD',
      status: 'RESOLVED',
      scanStatus: 'FLAGGED',
      createdAt: '2026-12-20T02:00:00.000Z',
      handledAt: '2026-12-20T03:00:00.000Z',
    },
  ],
};

function ListingsHarness() {
  const { query } = useHashLocation();
  return <ListingsPage query={query} />;
}

describe('ListingsPage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/listings');
    apiMocks.listAdminListings.mockReset().mockResolvedValue({
      items: [listingItem],
      nextCursor: null,
      total: 1,
    });
    apiMocks.getAdminListing.mockReset().mockResolvedValue(listingDetail);
  });

  it('applies URL filters, renders risk summaries and opens the detail', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      '',
      `#/listings?q=%E6%95%B0%E5%AD%A6&status=ON_SALE&category=TEXTBOOK&sellerId=${SELLER_ID}`,
    );
    render(<ListingsHarness />);
    expect(await screen.findByText('高等数学（第七版）上册')).toBeInTheDocument();
    expect(apiMocks.listAdminListings).toHaveBeenCalledWith({
      q: '数学',
      status: 'ON_SALE',
      category: 'TEXTBOOK',
      sellerId: SELLER_ID,
      limit: 20,
    });
    expect(screen.getByText(/共 1 本书目/)).toBeInTheDocument();
    expect(screen.getByText('¥28.00')).toBeInTheDocument();
    expect(screen.getByText('未决举报：1')).toBeInTheDocument();
    expect(screen.getByText('实拍图 1 张')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '查看详情' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/listings');
      expect(location.query).toEqual({
        id: LISTING_ID,
        q: '数学',
        status: 'ON_SALE',
        category: 'TEXTBOOK',
        sellerId: SELLER_ID,
      });
    });
    expect(apiMocks.getAdminListing).toHaveBeenCalledWith(LISTING_ID);
  });

  it('shows the read-only detail with condition note, images and 20-row summaries only', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', `#/listings?id=${LISTING_ID}`);
    render(<ListingsHarness />);
    expect(await screen.findByText('基本信息')).toBeInTheDocument();
    expect(apiMocks.getAdminListing).toHaveBeenCalledWith(LISTING_ID);
    expect(screen.getByText('书角有轻微磨损，无笔记')).toBeInTheDocument();
    expect(screen.getByText('实拍图（1 张）')).toBeInTheDocument();
    expect(screen.getByAltText('实拍图 1')).toHaveAttribute('src', '/uploads/listings/seller/a.jpg');
    expect(screen.getByText('处置记录（仅显示最近 20 条）')).toBeInTheDocument();
    expect(screen.getByText('预约记录（仅显示最近 20 条）')).toBeInTheDocument();
    expect(screen.getByText('举报记录（仅显示最近 20 条）')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /封禁账号/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /强制下架|永久移除/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '前往举报与处置' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '前往申诉复核' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回书目列表' }));
    await waitFor(() => {
      expect(parseHashLocation(window.location.hash).route).toBe('/listings');
      expect(parseHashLocation(window.location.hash).query).toEqual({});
    });
  });

  it('preserves pages when opening a listing detail and returning to the list', async () => {
    const user = userEvent.setup();
    const secondListing = {
      ...listingItem,
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      title: '另一本书目',
    };
    apiMocks.listAdminListings.mockImplementation(
      async ({ cursor }: { cursor?: string }) =>
        cursor
          ? { items: [secondListing], nextCursor: null, total: 2 }
          : { items: [listingItem], nextCursor: 'cursor-1', total: 2 },
    );
    window.history.replaceState(null, '', '#/listings?q=%E6%95%B0%E5%AD%A6&pages=2');
    render(<ListingsHarness />);
    expect(await screen.findByText('另一本书目')).toBeInTheDocument();
    expect(await screen.findAllByRole('button', { name: '查看详情' })).toHaveLength(2);

    await user.click(screen.getAllByRole('button', { name: '查看详情' })[0]);
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/listings');
      expect(location.query).toEqual({ q: '数学', pages: '2', id: LISTING_ID });
    });
    expect(await screen.findByText('基本信息')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回书目列表' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/listings');
      expect(location.query).toEqual({ q: '数学', pages: '2' });
    });
    expect(await screen.findByText('另一本书目')).toBeInTheDocument();
  });
});
