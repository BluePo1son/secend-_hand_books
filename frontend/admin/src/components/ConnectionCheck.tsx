import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Space, Tag } from 'antd';
import { adminApi } from '../services/api';
import { formatAdminError } from '../utils/errors';

type ConnectionState =
  | { kind: 'checking' }
  | { kind: 'ready' }
  | { kind: 'error'; message: string };

export function ConnectionCheck() {
  const [state, setState] = useState<ConnectionState>({ kind: 'checking' });

  const check = useCallback(async () => {
    setState({ kind: 'checking' });
    try {
      await adminApi.getReadiness();
      setState({ kind: 'ready' });
    } catch (error) {
      setState({ kind: 'error', message: formatAdminError(error, '无法连接服务，请稍后重试') });
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  return (
    <div className="connection-check">
      <Space size="small" wrap>
        <span className="connection-label">服务状态</span>
        {state.kind === 'checking' && <Tag>检查中…</Tag>}
        {state.kind === 'ready' && <Tag color="green">服务运行正常</Tag>}
        {state.kind === 'error' && <Tag color="red">服务暂不可用</Tag>}
        <Button size="small" onClick={() => void check()} loading={state.kind === 'checking'}>
          重新检查连接
        </Button>
      </Space>
      {state.kind === 'error' && (
        <Alert
          className="connection-error"
          type="warning"
          showIcon
          message="服务连通性检查未通过"
          description={state.message}
        />
      )}
    </div>
  );
}
