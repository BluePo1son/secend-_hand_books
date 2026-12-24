import { Alert, Button, Empty, Space, Spin, Typography } from 'antd';
import type { ReactNode } from 'react';

const { Text } = Typography;

export function LoadingState({ description = '正在加载…' }: { description?: string }) {
  return (
    <div className="async-state" role="status" aria-live="polite">
      <Spin />
      <Text type="secondary">{description}</Text>
    </div>
  );
}

export function EmptyState({ description }: { description: ReactNode }) {
  return (
    <div className="async-state">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={description} />
    </div>
  );
}

export function ErrorState({
  title = '加载失败',
  message,
  onRetry,
  retryText = '重新加载',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryText?: string;
}) {
  return (
    <Alert
      className="page-alert"
      type="error"
      showIcon
      title={title}
      description={
        <Space orientation="vertical" size="small">
          <span>{message}</span>
          {onRetry && (
            <Button size="small" onClick={onRetry}>
              {retryText}
            </Button>
          )}
        </Space>
      }
    />
  );
}
