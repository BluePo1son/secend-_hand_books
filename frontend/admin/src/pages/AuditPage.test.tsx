// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { ApiError } from '../services/api';
import { auditLogs } from '../test/fixtures';
import { AuditPage } from './AuditPage';

const apiMocks = vi.hoisted(() => ({
  listAuditLogs: vi.fn(),
  exportAuditLogs: vi.fn(),
}));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({ handleSessionError: vi.fn(() => false) }),
}));

interface ConfirmConfig {
  title?: ReactNode;
  content?: ReactNode;
  onOk?: (...args: unknown[]) => unknown;
}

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
    apiMocks.exportAuditLogs.mockReset();
  });

  afterEach(() => vi.restoreAllMocks());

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

  it('applies actor/action/keyword/date filters from the URL and writes keyword search to the URL', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      null,
      '',
      '#/audit?actorType=ADMIN&action=USER_BANNED&keyword=%E8%AF%88%E9%AA%97&from=2026-12-01&to=2026-12-07&targetType=USER',
    );
    render(<AuditHarness />);
    expect(await screen.findByText('REPORT_RESOLVED')).toBeInTheDocument();
    expect(apiMocks.listAuditLogs).toHaveBeenNthCalledWith(1, {
      targetType: 'USER',
      actorType: 'ADMIN',
      action: 'USER_BANNED',
      keyword: '诈骗',
      from: '2026-12-01',
      to: '2026-12-07',
      limit: 20,
    });

    const keywordBox = screen.getByLabelText('搜索审计关键词');
    await user.clear(keywordBox);
    await user.type(keywordBox, '退款{enter}');
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.route).toBe('/audit');
      expect(location.query).toEqual({
        targetType: 'USER',
        actorType: 'ADMIN',
        action: 'USER_BANNED',
        keyword: '退款',
        from: '2026-12-01',
        to: '2026-12-07',
      });
    });
    await waitFor(() =>
      expect(apiMocks.listAuditLogs).toHaveBeenLastCalledWith(
        expect.objectContaining({ keyword: '退款', limit: 20 }),
      ),
    );
  });

  it('confirms the range and filters before exporting CSV, then shows the exported filename', async () => {
    const user = userEvent.setup();
    let pendingConfirm: ConfirmConfig | undefined;
    const confirmSpy = vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => 'blob:mock-audit-export'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    apiMocks.exportAuditLogs.mockResolvedValue({
      filename: 'audit-logs-2026-12-01_2026-12-07.csv',
      blob: new Blob(['id,createdAt\r\n'], { type: 'text/csv' }),
    });
    window.history.replaceState(null, '', '#/audit?targetType=USER&from=2026-12-01&to=2026-12-07');
    const view = render(<AuditHarness />);
    try {
      expect(await screen.findByText('REPORT_RESOLVED')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '导出 CSV' }));
      expect(pendingConfirm?.title).toBe('确认导出审计日志 CSV？');
      expect(apiMocks.exportAuditLogs).not.toHaveBeenCalled();
      await act(async () => {
        await pendingConfirm?.onOk?.();
      });
      await waitFor(() =>
        expect(apiMocks.exportAuditLogs).toHaveBeenCalledWith({
          targetType: 'USER',
          from: '2026-12-01',
          to: '2026-12-07',
        }),
      );
      expect(await screen.findByText(/audit-logs-2026-12-01_2026-12-07\.csv/)).toBeInTheDocument();
      expect(screen.getByText(/AUDIT_LOG_EXPORTED/)).toBeInTheDocument();
      expect(clickSpy).toHaveBeenCalled();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-audit-export');
    } finally {
      view.unmount();
      confirmSpy.mockRestore();
      clickSpy.mockRestore();
      if (originalCreateObjectURL) {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: originalCreateObjectURL,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (originalRevokeObjectURL) {
        Object.defineProperty(URL, 'revokeObjectURL', {
          configurable: true,
          writable: true,
          value: originalRevokeObjectURL,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });

  it('blocks exports longer than 31 days before confirming and maps server export errors', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(Modal, 'confirm');
    window.history.replaceState(null, '', '#/audit?from=2026-12-01&to=2027-01-05');
    const view = render(<AuditHarness />);
    expect(await screen.findByText('REPORT_RESOLVED')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '导出 CSV' }));
    expect(await screen.findByText(/导出区间最多 31 个自然日/)).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(apiMocks.exportAuditLogs).not.toHaveBeenCalled();
    view.unmount();
    confirmSpy.mockRestore();

    let pendingConfirm: ConfirmConfig | undefined;
    const confirmSpy2 = vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
    apiMocks.exportAuditLogs.mockRejectedValue(
      new ApiError('too many rows', 422, 'EXPORT_ROW_LIMIT_EXCEEDED'),
    );
    window.history.replaceState(null, '', '#/audit?from=2026-12-01&to=2026-12-07');
    render(<AuditHarness />);
    expect(await screen.findByText('REPORT_RESOLVED')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '导出 CSV' }));
    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    expect(
      await screen.findByText(/导出命中行数超过 5000 行上限，请缩小筛选范围后重试/),
    ).toBeInTheDocument();
    confirmSpy2.mockRestore();
  });

  it('defaults the export start to six days before an explicit only-to date', async () => {
    const user = userEvent.setup();
    let pendingConfirm: ConfirmConfig | undefined;
    const confirmSpy = vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => 'blob:mock-audit-export-to-only'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    apiMocks.exportAuditLogs.mockResolvedValue({
      filename: 'audit-logs-2026-11-25_2026-12-01.csv',
      blob: new Blob(['id,createdAt\r\n'], { type: 'text/csv' }),
    });
    window.history.replaceState(null, '', '#/audit?to=2026-12-01');
    const view = render(<AuditHarness />);
    try {
      expect(await screen.findByText('REPORT_RESOLVED')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '导出 CSV' }));
      expect(pendingConfirm?.title).toBe('确认导出审计日志 CSV？');
      expect(apiMocks.exportAuditLogs).not.toHaveBeenCalled();

      await act(async () => {
        await pendingConfirm?.onOk?.();
      });
      await waitFor(() =>
        expect(apiMocks.exportAuditLogs).toHaveBeenCalledWith({
          from: '2026-11-25',
          to: '2026-12-01',
        }),
      );
      expect(await screen.findByText(/已导出 2026-11-25 至 2026-12-01 的审计日志/)).toBeInTheDocument();
    } finally {
      view.unmount();
      confirmSpy.mockRestore();
      clickSpy.mockRestore();
      if (originalCreateObjectURL) {
        Object.defineProperty(URL, 'createObjectURL', {
          configurable: true,
          writable: true,
          value: originalCreateObjectURL,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (originalRevokeObjectURL) {
        Object.defineProperty(URL, 'revokeObjectURL', {
          configurable: true,
          writable: true,
          value: originalRevokeObjectURL,
        });
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });
});
