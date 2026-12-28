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

  it('keeps partial enforcement success visible and retries only the report archive', async () => {
    const user = userEvent.setup();
    apiMocks.enforceListing.mockResolvedValueOnce({ id: 'case-1', caseType: 'FORCE_DELIST' });
    apiMocks.resolveReport
      .mockRejectedValueOnce(new Error('archive down'))
      .mockResolvedValueOnce({ ...openReport, status: 'RESOLVED' });

    render(<ReportsHarness />);
    await user.click(await screen.findByRole('button', { name: '查看并处理' }));
    const note = await screen.findByLabelText(/处理结论说明/);
    await user.type(note, '核实为欺诈，先处置');
    await user.click(screen.getByLabelText('书目处置（可选；需先核实举报成立）'));
    await user.click(
      await screen.findByText('强制下架书目（同步取消生效预约、会话只读；不回售）', {
        selector: '.ant-select-item-option-content',
      }),
    );
    await user.type(screen.getByLabelText(/具体原因/), '多次欺诈');
    await user.type(screen.getByLabelText(/规则依据/), '禁止欺诈');
    await user.click(screen.getByRole('button', { name: '确认强制下架并归档举报' }));
    expect(pendingConfirm?.title).toBe('确认强制下架书目？');

    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    expect(apiMocks.enforceListing).toHaveBeenCalledTimes(1);
    expect(apiMocks.resolveReport).toHaveBeenCalledTimes(1);
    expect(parseHashLocation(window.location.hash).query.id).toBe(REPORT_ID);
    expect(screen.getByText('举报详情与处置')).toBeInTheDocument();
    expect(screen.getAllByText(/书目处置已成功，但举报归档失败/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: '仅重试归档举报' }));
    expect(pendingConfirm?.title).toBe('确认归档该举报？');
    await act(async () => {
      await pendingConfirm?.onOk?.();
    });
    expect(apiMocks.enforceListing).toHaveBeenCalledTimes(1);
    expect(apiMocks.resolveReport).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(/已强制下架.*举报已处理并归档|举报已处理并归档/)).toBeInTheDocument();
    expect(parseHashLocation(window.location.hash).query.id).toBeUndefined();
  });

  it('keeps a newly opened detail and its typed note when an in-flight load more returns', async () => {
    const user = userEvent.setup();
    let resolveMore!: (value: { items: (typeof openReport)[]; nextCursor: null; total: number }) => void;
    apiMocks.listReports
      .mockReset()
      .mockResolvedValueOnce({ items: [openReport], nextCursor: 'cursor-1', total: 2 })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveMore = resolve;
          }),
      );
    render(<ReportsHarness />);
    expect(await screen.findByRole('button', { name: '加载更多' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '加载更多' }));
    await waitFor(() => expect(apiMocks.listReports).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole('button', { name: '查看并处理' }));
    const note = await screen.findByLabelText(/处理结论说明/);
    await user.type(note, '正在填写处理说明');

    await act(async () => {
      resolveMore({
        items: [{ ...openReport, id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', detail: '第二页举报' }],
        nextCursor: null,
        total: 2,
      });
      await Promise.resolve();
    });
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.query.pages).toBe('2');
      expect(location.query.id).toBe(REPORT_ID);
    });
    expect(screen.getByLabelText(/处理结论说明/)).toHaveValue('正在填写处理说明');
  });
});
