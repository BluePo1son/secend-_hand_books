// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { auditLogs } from '../test/fixtures';
import { AuditPage } from './AuditPage';

const apiMocks = vi.hoisted(() => ({ listAuditLogs: vi.fn() }));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({ handleSessionError: vi.fn(() => false) }),
}));

function AuditHarness() {
  const { query } = useHashLocation();
  return <AuditPage query={query} />;
}

describe('AuditPage cursor page restoration and URL pagination', () => {
  beforeEach(() => {
    apiMocks.listAuditLogs.mockReset().mockImplementation(async ({ cursor }: { cursor?: string }) =>
      cursor
        ? { items: [auditLogs[1]], nextCursor: null }
        : { items: [auditLogs[0]], nextCursor: 'cursor-1' },
    );
  });

  it('restores the first N cursor pages from the URL without needing a total', async () => {
    window.history.replaceState(null, '', '#/audit?pages=2&targetType=REPORT');
    render(<AuditHarness />);
    expect(await screen.findByText('REPORT_RESOLVED')).toBeInTheDocument();
    expect(await screen.findByText('REPORT_DISMISSED')).toBeInTheDocument();
    expect(apiMocks.listAuditLogs).toHaveBeenNthCalledWith(1, { targetType: 'REPORT', limit: 20 });
    expect(apiMocks.listAuditLogs).toHaveBeenNthCalledWith(2, { targetType: 'REPORT', cursor: 'cursor-1', limit: 20 });
    expect(screen.getByText('req-audit-102')).toBeInTheDocument();
    expect(screen.getByText('req-audit-101')).toBeInTheDocument();
    expect(screen.getByText(/<script>x<\/script> https:\/\/example.invalid/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '加载更多' })).not.toBeInTheDocument();
  });

  it('appends the next real cursor page and writes pages=2 to the URL for refresh/share', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '#/audit?targetType=REPORT');
    render(<AuditHarness />);
    expect(await screen.findByText('REPORT_RESOLVED')).toBeInTheDocument();
    const more = await screen.findByRole('button', { name: '加载更多' });
    await user.click(more);
    expect(await screen.findByText('REPORT_DISMISSED')).toBeInTheDocument();
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/audit');
      expect(location.query).toEqual({ pages: '2', targetType: 'REPORT' });
    });
    expect(apiMocks.listAuditLogs).toHaveBeenCalledTimes(2);
    expect(screen.getByText('REPORT_RESOLVED')).toBeInTheDocument();
  });
});
