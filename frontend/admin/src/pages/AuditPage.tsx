import { Alert, Button, Card, Select, Space, Table, Tag, Typography, type TableColumnsType } from 'antd';
import { EmptyState, ErrorState, LoadingState } from '../components/AsyncState';
import { useCursorList } from '../hooks/useCursorList';
import { navigate, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type { AuditLogItem } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminTime } from '../utils/format';
import { metadataSummary } from '../utils/governance';
import { parseEnumParam, parsePageCount } from '../utils/query';

const { Paragraph, Text } = Typography;
const TARGET_TYPES = ['ALL', 'ADMIN_USER', 'CAMPUS_VERIFICATION', 'INVITE_CODE', 'LOCATION', 'SYSTEM_SETTING', 'RESERVATION', 'REPORT', 'APPEAL', 'LISTING', 'USER'] as const;
type TargetTypeFilter = (typeof TARGET_TYPES)[number];
type AuditFilters = { targetType?: string };

export function AuditPage({ query }: { query: RouteQuery }) {
  const { handleSessionError } = useAuth();
  const targetType = parseEnumParam<TargetTypeFilter>(query, 'targetType', TARGET_TYPES, 'ALL');
  const pages = parsePageCount(query);
  const filters: AuditFilters = targetType === 'ALL' ? {} : { targetType };
  const list = useCursorList<AuditLogItem, AuditFilters>({
    filterKey: `targetType=${targetType}`,
    filters,
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit, targetType: selected }) =>
      adminApi.listAuditLogs({
        ...(selected ? { targetType: selected } : {}),
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '审计日志加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多审计日志失败，请重试',
  });

  const changeFilter = (value: TargetTypeFilter) => {
    navigate('/audit', { targetType: value });
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      navigate('/audit', { targetType, pages: loaded > 1 ? loaded : undefined }, { replace: true });
    }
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
          <div><h1 className="page-heading">审计日志</h1><p className="page-description">只读查询运营操作留痕，可按目标类型筛选。日志不提供编辑、删除或导出；所有字段与操作摘要均按纯文本显示，外部链接不可点击。</p></div>
          <Space wrap>
            <Select aria-label="审计目标类型筛选" value={targetType} onChange={changeFilter} style={{ width: 190 }} options={TARGET_TYPES.map((value) => ({ value, label: value === 'ALL' ? '全部目标类型' : value }))} />
            <Button onClick={list.refresh} loading={list.loading}>刷新日志</Button>
          </Space>
        </div>
      </Card>
      {list.loadMoreError && <ErrorState title="加载更多失败" message={list.loadMoreError} onRetry={() => void loadMore()} retryText="重试加载更多" />}
      {list.loadError && !list.loading ? (
        <ErrorState title="审计日志加载失败" message={list.loadError} onRetry={list.refresh} />
      ) : (
        <Card className="page-card table-card">
          <Table<AuditLogItem> rowKey="id" columns={columns} dataSource={list.items} loading={list.loading} pagination={false} locale={{ emptyText: list.loading ? <LoadingState description="正在加载审计日志…" /> : <EmptyState description="当前筛选条件下暂无审计日志" /> }} scroll={{ x: 1100 }} />
          {list.nextCursor && <div className="pagination-footer"><Button onClick={() => void loadMore()} loading={list.loadingMore} disabled={list.loadingMore || list.loading}>加载更多</Button></div>}
        </Card>
      )}
      {list.loadingMore && <Alert type="info" showIcon message="正在加载下一页审计日志…" />}
    </Space>
  );
}
