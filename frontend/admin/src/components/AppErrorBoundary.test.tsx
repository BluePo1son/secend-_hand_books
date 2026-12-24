// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppErrorBoundary } from './AppErrorBoundary';

function Broken(): never {
  throw new Error('render exploded with secret payload');
}

describe('AppErrorBoundary', () => {
  it('renders a safe fallback without leaking error details and offers retry', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(<AppErrorBoundary><Broken /></AppErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('页面出现异常');
    expect(screen.getByText(/已提交的结果以服务端为准/)).toBeInTheDocument();
    expect(screen.queryByText(/secret payload/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '刷新页面' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重新尝试' }));
    expect(screen.getByRole('alert')).toHaveTextContent('页面出现异常');
    consoleSpy.mockRestore();
  });
});
