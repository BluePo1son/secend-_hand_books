// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type AdminApi } from '../services/api';
import { AuthProvider, useAuth } from './AuthContext';

function Probe() {
  const { status, admin, notice, handleSessionError } = useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="admin">{admin?.username ?? 'none'}</span>
      <span data-testid="notice">{notice}</span>
      <button onClick={() => handleSessionError(new ApiError('expired', 401, 'ADMIN_AUTH_INVALID_SESSION', 'req-auth-1'))}>模拟过期</button>
    </div>
  );
}

describe('AuthProvider session expiry', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '#/reports?status=OPEN');
  });

  it('clears the admin and reports an expired session when session restore returns ADMIN_AUTH_INVALID_SESSION', async () => {
    const client = {
      getMe: vi.fn().mockRejectedValueOnce(new ApiError('expired', 401, 'ADMIN_AUTH_INVALID_SESSION', 'req-auth-1')),
    } as unknown as AdminApi;
    render(<AuthProvider client={client}><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    expect(screen.getByTestId('admin')).toHaveTextContent('none');
    expect(screen.getByTestId('notice')).toHaveTextContent('登录状态已失效，请重新登录');
  });

  it('expires the in-memory session on a later 401 without storing tokens', async () => {
    const admin = { id: 'a1', username: 'operator', role: 'OPERATOR' as const };
    const client = {
      getMe: vi.fn().mockResolvedValueOnce(admin),
    } as unknown as AdminApi;
    const user = userEvent.setup();
    render(<AuthProvider client={client}><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('authenticated'));
    await user.click(screen.getByRole('button', { name: '模拟过期' }));
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('anonymous'));
    expect(screen.getByTestId('admin')).toHaveTextContent('none');
    expect(window.location.hash).toBe('#/login');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });
});
