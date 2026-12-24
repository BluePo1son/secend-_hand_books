// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../services/api';
import { LoginPage } from './LoginPage';

const auth = vi.hoisted(() => ({
  login: vi.fn(),
  notice: '',
  clearNotice: vi.fn(),
}));

vi.mock('../state/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../components/ConnectionCheck', () => ({ ConnectionCheck: () => <div>服务状态检查区域</div> }));

describe('LoginPage', () => {
  beforeEach(() => {
    auth.login.mockReset();
    auth.clearNotice.mockReset();
    window.history.replaceState(null, '', '#/login');
  });

  it('uses formal copy, validates empty credentials and surfaces backend requestId on failure', async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    expect(screen.getByText('仅限本校授权运营人员使用')).toBeInTheDocument();
    expect(screen.queryByText(/本地联调|联调演示|M1 连通性|M2 真实接口/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '登录运营后台' }));
    expect(screen.getByText('请输入管理员账号和密码')).toBeInTheDocument();
    expect(auth.login).not.toHaveBeenCalled();

    auth.login.mockRejectedValueOnce(new ApiError('bad credentials', 401, 'ADMIN_INVALID_CREDENTIALS', 'req-login-1'));
    await user.type(screen.getByLabelText('管理员账号'), ' operator ');
    await user.type(screen.getByLabelText('密码'), 'wrong');
    await user.click(screen.getByRole('button', { name: '登录运营后台' }));
    expect(await screen.findByText('管理员账号或密码错误（参考编号：req-login-1）')).toBeInTheDocument();
    expect(auth.login).toHaveBeenCalledWith('operator', 'wrong');
    expect(auth.clearNotice).toHaveBeenCalled();
  });

  it('navigates into the console after successful login and clears the password field', async () => {
    const user = userEvent.setup();
    auth.login.mockResolvedValueOnce({ id: 'a1', username: 'admin', role: 'SUPER_ADMIN' });
    render(<LoginPage />);
    const password = screen.getByLabelText('密码');
    await user.type(screen.getByLabelText('管理员账号'), 'admin');
    await user.type(password, 'secret-value');
    await user.click(screen.getByRole('button', { name: '登录运营后台' }));
    await waitFor(() => expect(window.location.hash).toBe('#/verifications'));
    expect(password).toHaveValue('');
  });
});
