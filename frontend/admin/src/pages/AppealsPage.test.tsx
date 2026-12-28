// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { APPEAL_ID, submittedAppeal } from '../test/fixtures';
import { AppealsPage } from './AppealsPage';

const apiMocks = vi.hoisted(() => ({
  listAppeals: vi.fn(),
  decideAppeal: vi.fn(),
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

function AppealsHarness() {
  const { query } = useHashLocation();
  return <AppealsPage query={query} />;
}

describe('AppealsPage review confirmation and role display', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/appeals?status=SUBMITTED&scanStatus=FLAGGED');
    apiMocks.listAppeals.mockReset().mockResolvedValue({ items: [submittedAppeal], nextCursor: null, total: 1 });
    apiMocks.decideAppeal.mockReset().mockResolvedValue({
      ...submittedAppeal,
      status: 'ACCEPTED',
      decisionNote: '复核通过',
      resultingStatus: 'ON_SALE',
      decidedAt: '2026-12-24T04:00:00.000Z',
    });
    auth.admin = { id: 'admin-1', username: 'admin', role: 'SUPER_ADMIN' };
    auth.handleSessionError.mockClear();
  });

  it('keeps the explicit irreversible confirmation modal and sends the chosen restoration only after final confirmation', async () => {
    const user = userEvent.setup();
    render(<AppealsHarness />);
    expect(await screen.findByRole('button', { name: '查看并复核' })).toBeInTheDocument();
    expect(apiMocks.listAppeals).toHaveBeenCalledWith({ status: 'SUBMITTED', scanStatus: 'FLAGGED', limit: 20 });

    await user.click(screen.getByRole('button', { name: '查看并复核' }));
    await waitFor(() => expect(parseHashLocation(window.location.hash).query.id).toBe(APPEAL_ID));
    expect(screen.getAllByText(/不渲染 HTML/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/文本证据引用 https:\/\/example.invalid/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /接受申诉并恢复/ }));
    expect(screen.getByText('接受申诉并执行恢复（不可轻易撤销）')).toBeInTheDocument();
    expect(apiMocks.decideAppeal).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/复核结果说明/), ' 复核通过 ');
    await user.click(screen.getByRole('button', { name: '确认接受并恢复在售' }));
    await waitFor(() =>
      expect(apiMocks.decideAppeal).toHaveBeenCalledWith(APPEAL_ID, {
        decision: 'ACCEPTED',
        decisionNote: '复核通过',
        restorationStatus: 'ON_SALE',
      }),
    );
    expect(await screen.findByText(/申诉已接受并记录恢复结果/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '确认接受并恢复在售' })).not.toBeInTheDocument();
  });

  it('does not render accept/restore for OPERATOR while keeping reject available', async () => {
    auth.admin = { id: 'ops-1', username: 'operator', role: 'OPERATOR' };
    const user = userEvent.setup();
    render(<AppealsHarness />);
    await user.click(await screen.findByRole('button', { name: '查看并复核' }));
    expect(screen.queryByRole('button', { name: /接受申诉并恢复/ })).not.toBeInTheDocument();
    expect(screen.getByText(/当前为运营人员：仅可驳回申诉/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '驳回申诉并填写结果说明' }));
    expect(screen.getByText('驳回申诉')).toBeInTheDocument();
    expect(apiMocks.decideAppeal).not.toHaveBeenCalled();
  });

  it('keeps a newly opened detail and its typed decision note when an in-flight load more returns', async () => {
    const user = userEvent.setup();
    let resolveMore!: (value: { items: (typeof submittedAppeal)[]; nextCursor: null; total: number }) => void;
    apiMocks.listAppeals
      .mockReset()
      .mockResolvedValueOnce({ items: [submittedAppeal], nextCursor: 'cursor-1', total: 2 })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveMore = resolve;
          }),
      );
    render(<AppealsHarness />);
    expect(await screen.findByRole('button', { name: '加载更多' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '加载更多' }));
    await waitFor(() => expect(apiMocks.listAppeals).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole('button', { name: '查看并复核' }));
    await user.click(await screen.findByRole('button', { name: '驳回申诉并填写结果说明' }));
    const decisionNote = await screen.findByLabelText(/驳回结果说明/);
    await user.type(decisionNote, '正在填写复核意见');

    await act(async () => {
      resolveMore({
        items: [{ ...submittedAppeal, id: 'abababab-abab-4bab-8bab-abababababab' }],
        nextCursor: null,
        total: 2,
      });
      await Promise.resolve();
    });
    await waitFor(() => {
      const location = parseHashLocation(window.location.hash);
      expect(location.query.pages).toBe('2');
      expect(location.query.id).toBe(APPEAL_ID);
    });
    expect(screen.getByLabelText(/驳回结果说明/)).toHaveValue('正在填写复核意见');
  });
});
