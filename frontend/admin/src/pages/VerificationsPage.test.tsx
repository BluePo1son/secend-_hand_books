// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHashLocation, useHashLocation } from '../router';
import { VerificationsPage } from './VerificationsPage';
import type { VerificationItem } from '../services/types';

const apiMocks = vi.hoisted(() => ({
  listVerifications: vi.fn(),
  approveVerification: vi.fn(),
  rejectVerification: vi.fn(),
}));
vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return { ...actual, adminApi: apiMocks };
});
vi.mock('../state/AuthContext', () => ({
  useAuth: () => ({ handleSessionError: vi.fn(() => false) }),
}));

const record: VerificationItem = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  userId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  method: 'INVITE',
  status: 'PENDING',
  statement: null,
  decisionReason: null,
  submittedAt: '2026-12-24T00:00:00.000Z',
  reviewedAt: null,
  reviewedByAdminId: null,
  user: { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', nickname: '待审同学', campusVerificationStatus: 'PENDING', status: 'ACTIVE' },
};

function Harness() {
  const { query } = useHashLocation();
  return <VerificationsPage query={query} />;
}

describe('VerificationsPage URL filter state', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/verifications');
    apiMocks.listVerifications.mockReset().mockResolvedValue({
      items: [record],
      nextCursor: null,
      total: 1,
    });
  });

  it('loads the default pending filter and switches via URL to rejected records', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(await screen.findByText('待审同学')).toBeInTheDocument();
    expect(screen.getByText(/共 1 条认证记录/)).toBeInTheDocument();
    expect(apiMocks.listVerifications).toHaveBeenLastCalledWith('PENDING', { limit: 20 });

    await user.click(screen.getByLabelText('认证状态筛选'));
    await user.click(await screen.findByText('已驳回', { selector: '.ant-select-item-option-content' }));
    expect(parseHashLocation(window.location.hash).query).toEqual({ status: 'REJECTED' });
    await vi.waitFor(() =>
      expect(apiMocks.listVerifications).toHaveBeenLastCalledWith('REJECTED', { limit: 20 }),
    );
  });
});
