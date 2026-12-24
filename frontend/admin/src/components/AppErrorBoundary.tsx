import { Component, type ReactNode } from 'react';
import { Button, Result, Space } from 'antd';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

/** Catches render failures outside async request handling; async errors stay with their callers. */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  private reset = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="boot-screen error-boundary" role="alert">
        <Result
          status="error"
          title="页面出现异常"
          subTitle="当前页面未能正常显示。你可以重试，或刷新页面后继续操作；已提交的结果以服务端为准。"
          extra={
            <Space wrap>
              <Button type="primary" onClick={this.reset}>
                重新尝试
              </Button>
              <Button onClick={() => window.location.reload()}>刷新页面</Button>
            </Space>
          }
        />
      </div>
    );
  }
}
