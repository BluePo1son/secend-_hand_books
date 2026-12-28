// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { LISTING_ID, SELLER_ID } from '../test/fixtures';
import type { AdminReservationDetail, AdminReservationItem } from '../services/types';
import { ReservationsPage } from './ReservationsPage';

const apiMocks = vi.hoisted(() => ({
  listAdminReservations: vi.fn(),
  getAdminReservation: vi.fn(),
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

const RESERVATION_ID = '88888888-8888-4888-8888-888888888888';
const BUYER_ID = '55555555-5555-4555-8555-555555555555';

const reservationItem: AdminReservationItem = {
  id: RESERVATION_ID,
  status: 'CONFIRMED',
  slotStart: '2026-12-24T02:00:00.000Z',
  slotEnd: '2026-12-24T02:30:00.000Z',
  locationNameSnapshot: '图书馆门口',
  confirmationDeadline: '2026-12-23T13:00:00.000Z',
  respondedAt: '2026-12-23T01:00:00.000Z',
  completedAt: null,
  cancelledAt: null,
  cancelledBy: null,
  createdAt: '2026-12-22T01:00:00.000Z',
  buyer: { id: BUYER_ID, nickname: '买书同学', status: 'ACTIVE' },
  seller: { id: SELLER_ID, nickname: '卖书同学', status: 'ACTIVE' },
  listing: {
    id: LISTING_ID,
    title: '高等数学（第七版）上册',
    status: 'RESERVED',
    priceCents: 2800,
    coverSource: 'SELLER',
    coverImageUrl: '/uploads/listings/seller/a.jpg',
  },
};

const reservationDetail: AdminReservationDetail = {
  ...reservationItem,
  locationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  note: '请带现金',
  cancelReason: null,
  rejectReason: null,
  updatedAt: '2026-12-23T01:00:00.000Z',
  buyer: { ...reservationItem.buyer, studentIdMasked: '2023****12' },
  seller: { ...reservationItem.seller, studentIdMasked: '2022****08' },
};

function ReservationsHarness() {
  const { query } = useHashLocation();
  return <ReservationsPage query={query} />;
}

describe('ReservationsPage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/reservations');
    apiMocks.listAdminReservations.mockReset().mockResolvedValue({
      items: [reservationItem],
      nextCursor: null,
      total: 1,
    });
    apiMocks.getAdminReservation.mockReset().mockResolvedValue(reservationDetail);
  });

  it('applies URL filters and opens the read-only detail with masked student IDs', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      '',
      `#/reservations?status=CONFIRMED&buyerId=${BUYER_ID}&slotDate=2026-12-24`,
    );
    render(<ReservationsHarness />);
    expect(await screen.findByText('买书同学')).toBeInTheDocument();
    expect(apiMocks.listAdminReservations).toHaveBeenCalledWith({
      status: 'CONFIRMED',
      buyerId: BUYER_ID,
      slotDate: '2026-12-24',
      limit: 20,
    });
    expect(screen.getByText(/共 1 条预约/)).toBeInTheDocument();
    expect(screen.getByText('已确认', { selector: '.ant-tag' })).toBeInTheDocument();
    expect(screen.getByText('¥28.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '查看详情' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/reservations');
      expect(location.query).toEqual({
        id: RESERVATION_ID,
        status: 'CONFIRMED',
        buyerId: BUYER_ID,
        slotDate: '2026-12-24',
      });
    });
    expect(apiMocks.getAdminReservation).toHaveBeenCalledWith(RESERVATION_ID);
  });

  it('renders note, cancel/reject reasons and masked student IDs on the detail view', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      '',
      `#/reservations?id=${RESERVATION_ID}&status=CONFIRMED`,
    );
    render(<ReservationsHarness />);
    expect(await screen.findByText('预约详情')).toBeInTheDocument();
    expect(screen.getByText('请带现金')).toBeInTheDocument();
    expect(screen.getByText('2023****12')).toBeInTheDocument();
    expect(screen.getByText('2022****08')).toBeInTheDocument();
    expect(screen.getByText('图书馆门口')).toBeInTheDocument();
    expect(screen.getByText('买家备注')).toBeInTheDocument();
    expect(screen.getByText('取消原因')).toBeInTheDocument();
    expect(screen.getByText('卖家拒绝原因')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '查看书目详情' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /取消预约|修改/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回预约列表' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/reservations');
      expect(location.query).toEqual({ status: 'CONFIRMED' });
    });
  });

  it('preserves pages when opening a reservation detail and returning to the list', async () => {
    const user = userEvent.setup();
    const secondReservation = {
      ...reservationItem,
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    };
    apiMocks.listAdminReservations.mockImplementation(
      async ({ cursor }: { cursor?: string }) =>
        cursor
          ? { items: [secondReservation], nextCursor: null, total: 2 }
          : { items: [reservationItem], nextCursor: 'cursor-1', total: 2 },
    );
    window.history.replaceState(null, '', '#/reservations?status=CONFIRMED&pages=2');
    render(<ReservationsHarness />);
    expect(await screen.findByText(/共 2 条预约/)).toBeInTheDocument();
    expect(await screen.findAllByRole('button', { name: '查看详情' })).toHaveLength(2);

    await user.click(screen.getAllByRole('button', { name: '查看详情' })[0]);
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/reservations');
      expect(location.query).toEqual({ status: 'CONFIRMED', pages: '2', id: RESERVATION_ID });
    });
    expect(await screen.findByText('预约详情')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回预约列表' }));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/reservations');
      expect(location.query).toEqual({ status: 'CONFIRMED', pages: '2' });
    });
    expect(await screen.findByText(/共 2 条预约/)).toBeInTheDocument();
  });
});
