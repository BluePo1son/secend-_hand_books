import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Select, Space, Table, Tag, Typography, type TableColumnsType } from 'antd';
import { adminApi } from '../services/api';
import type { AuditLogItem } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { formatAdminTime } from '../utils/format';
import { metadataSummary } from '../utils/governance';
import { createLatestRequestCoordinator } from '../utils/latest-request';

const { Paragraph, Text } = Typography;
const TARGET_TYPES = ['ALL', 'ADMIN_USER', 'CAMPUS_VERIFICATION', 'INVITE_CODE', 'LOCATION', 'SYSTEM_SETTING', 'RESERVATION', 'REPORT', 'APPEAL', 'LISTING', 'USER'];

export function AuditPage() {
  const { handleSessionError } = useAuth();
  const requests = useRef(createLatestRequestCoordinator()).current;
  const [targetType, setTargetType] = useState('ALL');
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const refresh = () => { requests.invalidate(); setReloadKey((v) => v + 1); };

  useEffect(() => {
    let cancelled = false;
    const token = requests.begin();
    setLoading(true); setLoadError(''); setFeedback(''); setLoadingMore(false); setItems([]); setNextCursor(null);
    adminApi.listAuditLogs({ ...(targetType === 'ALL' ? {} : { targetType }), limit: 20 }).then((page) => {
      if (cancelled || !requests.isCurrent(token)) return;
      setItems(page.items); setNextCursor(page.nextCursor); setLoading(false);
    }).catch((error: unknown) => {
      if (cancelled || !requests.isCurrent(token)) return;
      if (handleSessionError(error)) return;
      setItems([]); setNextCursor(null); setLoading(false);
      setLoadError(formatAdminError(error, '审计日志加载失败，请稍后重试'));
    });
    return () => { cancelled = true; };
  }, [targetType, reloadKey, handleSessionError, requests]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore || loading) return;
    const token = requests.begin(); setLoadingMore(true);
    try {
      const page = await adminApi.listAuditLogs({ ...(targetType === 'ALL' ? {} : { targetType }), cursor: nextCursor, limit: 20 });
      if (!requests.isCurrent(token)) return;
      const seen = new Set(items.map((item) => item.id));
      setItems([...items, ...page.items.filter((item) => !seen.has(item.id))]);
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (!requests.isCurrent(token)) return;
      if (handleSessionError(error)) return;
      setFeedback(formatAdminError(error, '加载更多审计日志失败，请重试'));
    } finally { if (requests.isCurrent(token)) setLoadingMore(false); }
  };

  const columns: TableColumnsType<AuditLogItem> = [
    { title: '时间 / 日志 ID', key: 'time', width: 175, render: (_, r) => <Space direction="vertical" size={2}><Text>{formatAdminTime(r.createdAt)}</Text><Text className="mono-small">#{r.id}</Text></Space> },
    { title: '操作者 Actor', key: 'actor', width: 230, render: (_, r) => <Space direction="vertical" size={2}><Tag color={r.actorType === 'ADMIN' ? 'blue' : 'default'}>{r.actorType}</Tag><Text className="mono-small">{r.actorId}</Text></Space> },
    { title: '动作 Action', dataIndex: 'action', key: 'action', width: 220, render: (value: string) => <Tag>{value}</Tag> },
    { title: '目标 Target', key: 'target', width: 230, render: (_, r) => <Space direction="vertical" size={2}><Text strong>{r.targetType}</Text><Text className="mono-small">{r.targetId}</Text></Space> },
    { title: '请求编号 Request ID', dataIndex: 'requestId', key: 'requestId', width: 210, render: (value: string | null) => <Text className="mono-small">{value ?? '—'}</Text> },
    { title: 'Metadata 摘要（纯文本，只读）', key: 'metadata', render: (_, r) => <Paragraph className="table-paragraph audit-metadata" ellipsis={{ rows: 5, expandable: true, symbol: '展开' }}>{metadataSummary(r.metadata)}</Paragraph> },
  ];

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div><h1 className="page-heading">审计日志</h1><p className="page-description">仅追加的治理操作留痕，只读查询，不提供编辑、删除或导出。按合同支持 targetType 与游标分页；不支持操作者/动作/时间范围服务端筛选。所有字段与 metadata 仅按纯文本显示，外部链接不可点击。</p></div>
          <Space wrap>
            <Select aria-label="审计目标类型筛选" value={targetType} onChange={(v) => { requests.invalidate(); setTargetType(v); setFeedback(''); }} style={{ width: 190 }} options={TARGET_TYPES.map((value) => ({ value, label: value === 'ALL' ? '全部目标类型' : value }))} />
            <Button onClick={refresh} loading={loading}>刷新日志</Button>
          </Space>
        </div>
      </Card>
      {feedback && <Alert className="page-alert" type="error" showIcon message={feedback} closable onClose={() => setFeedback('')} />}
      {loadError && <Alert className="page-alert" type="error" showIcon message={loadError} />}
      <Card className="page-card table-card">
        <Table<AuditLogItem> rowKey="id" columns={columns} dataSource={items} loading={loading} pagination={false} locale={{ emptyText: loading ? '正在加载审计日志…' : loadError ? '加载失败，请重试' : '当前筛选条件下暂无审计日志' }} scroll={{ x: 1100 }} />
        {nextCursor && <div className="pagination-footer"><Button onClick={() => void loadMore()} loading={loadingMore} disabled={loadingMore || loading}>加载更多</Button></div>}
      </Card>
    </Space>
  );
}
