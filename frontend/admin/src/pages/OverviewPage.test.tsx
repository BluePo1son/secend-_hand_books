// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { ApiError } from '../services/api';
import type { AdminOverview } from '../services/types';
import { overviewRange } from '../utils/admin-query';
import { OverviewPage } from './OverviewPage';

const apiMocks = vi.hoisted(() => ({ getOverview: vi.fn() }));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({ handleSessionError: vi.fn(() => false) }),
}));

const overview: AdminOverview = {
  generatedAt: '2026-12-24T04:00:00.000Z',
  timezone: 'Asia/Shanghai',
  range: { from: '2026-12-18', to: '2026-12-24' },
  totals: {
    users: { total: 100, active: 95, banned: 5, verified: 80, pendingVerification: 3, newInRange: 12 },
    listings: {
      total: 60,
      onSale: 30,
      reservationPending: 4,
      reserved: 6,
      sold: 15,
      delisted: 2,
      forceDelisted: 2,
      removed: 1,
      newInRange: 8,
    },
    reservations: {
      total: 40,
      pendingConfirmation: 3,
      confirmed: 5,
      completed: 20,
      rejected: 4,
      cancelled: 6,
      expired: 2,
      newInRange: 9,
    },
    reports: { open: 4, inReview: 1, resolved: 10, dismissed: 5, flaggedPending: 2 },
    appeals: { submitted: 2, underReview: 1, accepted: 3, rejected: 1 },
    enforcementCases: { activeForceDelist: 2, activePermanentRemove: 1, revoked: 1 },
  },
  todos: {
    pendingVerifications: 3,
    openReports: 5,
    flaggedPendingReports: 2,
    pendingAppeals: 3,
  },
  trend: [
    {
      date: '2026-12-18',
      newUsers: 1,
      newListings: 2,
      newReservations: 3,
      completedReservations: 4,
      newReports: 5,
      resolvedReports: 6,
      decidedAppeals: 7,
    },
    {
      date: '2026-12-24',
      newUsers: 9,
      newListings: 8,
      newReservations: 7,
      completedReservations: 6,
      newReports: 5,
      resolvedReports: 4,
      decidedAppeals: 3,
    },
  ],
};

function OverviewHarness() {
  const { query } = useHashLocation();
  return <OverviewPage query={query} />;
}

describe('OverviewPage', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/overview');
    apiMocks.getOverview.mockReset().mockResolvedValue(overview);
  });

  it('loads the default 7-day range, renders todos/totals/trend and switches range via URL', async () => {
    const user = userEvent.setup();
    render(<OverviewHarness />);
    expect(await screen.findByText('待办队列')).toBeInTheDocument();
    expect(apiMocks.getOverview).toHaveBeenCalledWith(overviewRange('7'));
    expect(screen.getAllByText('3').length).toBeGreaterThan(0);
    expect(screen.getByText(/其中 2 条建议优先复核/)).toBeInTheDocument();
    expect(screen.getByText('按日趋势（2026-12-18 至 2026-12-24）')).toBeInTheDocument();
    expect(screen.getByText('2026-12-18')).toBeInTheDocument();
    expect(screen.getByText(/书目无成交时间字段/)).toBeInTheDocument();

    await user.click(screen.getByText('最近 30 天'));
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/overview');
      expect(location.query).toEqual({ range: '30' });
    });
    await waitFor(() =>
      expect(apiMocks.getOverview).toHaveBeenLastCalledWith(overviewRange('30')),
    );

    await user.click(screen.getByText('最近 7 天'));
    await waitFor(() => {
      expect(parseHashLocation(window.location.hash).query).toEqual({});
    });
  });

  it('maps overview range errors to the admin error copy', async () => {
    apiMocks.getOverview.mockRejectedValue(
      new ApiError('range too large', 422, 'OVERVIEW_RANGE_TOO_LARGE'),
    );
    render(<OverviewHarness />);
    expect(await screen.findByText(/总览统计区间最多 90 天，请缩小日期范围/)).toBeInTheDocument();
  });
});
