// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmptyState, ErrorState, LoadingState } from './AsyncState';

describe('AsyncState shared feedback', () => {
  it('distinguishes loading, empty and error states and preserves requestId text', async () => {
    const retry = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<LoadingState description="正在加载审计日志…" />);
    expect(screen.getByRole('status')).toHaveTextContent('正在加载审计日志…');
    rerender(<EmptyState description="暂无数据" />);
    expect(screen.getByText('暂无数据')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    rerender(<ErrorState title="加载失败" message="服务不可用（参考编号：req-123）" onRetry={retry} />);
    expect(screen.getByText('服务不可用（参考编号：req-123）')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '重新加载' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
