// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal } from 'antd';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { openReport, REPORT_ID } from '../test/fixtures';
import { ReportsPage } from './ReportsPage';

const apiMocks = vi.hoisted(() => ({
  listReports: vi.fn(),
  resolveReport: vi.fn(),
  enforceListing: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  admin: { id: 'admin-1', username: 'admin', role: 'SUPER_ADMIN' as 'SUPER_ADMIN' | 'OPERATOR' },
  handleSessionError: vi.fn(() => false),
}));

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({ useAuth: () => auth }));

interface ConfirmConfig {
  title?: ReactNode;
  content?: ReactNode;
  okText?: ReactNode;
  onOk?: (...args: unknown[]) => unknown;
}

function ReportsHarness() {
  const { query } = useHashLocation();
  return <ReportsPage query={query} />;
}

describe('ReportsPage URL filters, detail and terminal confirmation', () => {
  let pendingConfirm: ConfirmConfig | undefined;

  beforeEach(() => {
    jsonReset();
    apiMocks.listReports.mockReset().mockResolvedValue({ items: [openReport], nextCursor: null, total: 1 });
    apiMocks.resolveReport.mockReset().mockResolvedValue({ ...openReport, status: 'RESOLVED', resolutionNote: '核实后仅归档' });
    apiMocks.enforceListing.mockReset();
    auth.admin = { id: 'admin-1', username: 'admin', role: 'SUPER_ADMIN' };
    auth.handleSessionError.mockClear();
    pendingConfirm = undefined;
    vi.spyOn(Modal, 'confirm').mockImplementation((config) => {
      pendingConfirm = config as unknown as ConfirmConfig;
      return { destroy: vi.fn(), update: vi.fn() } as unknown as ReturnType<typeof Modal.confirm>;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function jsonReset() {
    window.history.replaceState(null, '', '#/reports?status=OPEN&scanStatus=FLAGGED');
  }

  it('loads URL-backed filters, writes the detail ID, confirms archive-only resolution and refreshes', async () => {
    const user = userEvent.setup();
    render(<ReportsHarness />);
    expect(await screen.findByRole('button', { name: '查看并处理' })).toBeInTheDocument();
    expect(apiMocks.listReports).toHaveBeenCalledWith({ status: 'OPEN', scanStatus: 'FLAGGED', limit: 20 });
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '查看并处理' }));
    await waitFor(() => expect(parseHashLocation(window.location.hash).query.id).toBe(REPORT_ID));
    expect(screen.getByText('举报详情与处置')).toBeInTheDocument();
    const note = await screen.findByLabelText(/处理结论说明/);
    await user.type(note, '  核实后仅归档  ');
    await user.click(screen.getByRole('button', { name: '提交处理结论' }));

    expect(pendingConfirm?.title).toBe('确认归档该举报？');
    expect(apiMocks.resolveReport).not.toHaveBeenCalled();
    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    await waitFor(() =>
      expect(apiMocks.resolveReport).toHaveBeenCalledWith(REPORT_ID, {
        status: 'RESOLVED',
        resolutionNote: '核实后仅归档',
      }),
    );
    expect(apiMocks.enforceListing).not.toHaveBeenCalled();
    expect(await screen.findByText(/举报已处理并归档/)).toBeInTheDocument();
    expect(parseHashLocation(window.location.hash).query.id).toBeUndefined();
  });

  it('shows a recoverable missing-detail state instead of inventing a record outside loaded results', async () => {
    apiMocks.listReports.mockResolvedValueOnce({ items: [], nextCursor: null, total: 0 });
    window.history.replaceState(null, '', '#/reports?status=OPEN&id=99999999-9999-4999-8999-999999999999');
    render(<ReportsHarness />);
    expect(await screen.findByText('当前结果中未找到该举报')).toBeInTheDocument();
    expect(screen.queryByText(/举报 ID：/)).not.toBeInTheDocument();
    expect(apiMocks.resolveReport).not.toHaveBeenCalled();
  });
});
