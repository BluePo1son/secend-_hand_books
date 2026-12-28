import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { EmptyState, ErrorState, LoadingState } from '../components/AsyncState';
import { useCursorList } from '../hooks/useCursorList';
import { navigate, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type { AdminActorType, AuditExportParams, AuditLogItem } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { formatAdminTime } from '../utils/format';
import { metadataSummary } from '../utils/governance';
import { shanghaiDate } from '../utils/admin-query';
import { parseEnumParam, parsePageCount, parseUuidParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const TARGET_TYPES = [
  'ALL',
  'ADMIN_USER',
  'CAMPUS_VERIFICATION',
  'INVITE_CODE',
  'LOCATION',
  'SYSTEM_SETTING',
  'RESERVATION',
  'REPORT',
  'APPEAL',
  'LISTING',
  'USER',
  'AUDIT_LOG',
] as const;
const ACTOR_TYPES = ['ALL', 'ADMIN', 'USER', 'SYSTEM'] as const;
type TargetTypeFilter = (typeof TARGET_TYPES)[number];
type ActorTypeFilter = (typeof ACTOR_TYPES)[number];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_EXPORT_DAYS = 31;

type AuditFilters = {
  targetType?: string;
  actorType?: AdminActorType;
  actorId?: string;
  action?: string;
  keyword?: string;
  from?: string;
  to?: string;
};

function parseDateParam(query: RouteQuery, key: string): string {
  const value = query[key]?.trim();
  return value && DATE_PATTERN.test(value) ? value : '';
}

function spanDays(from: string, to: string): number | null {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
    return null;
  }
  return Math.round((end - start) / 86400000) + 1;
}

function shiftDate(date: string, days: number): string {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed)) {
    return date;
  }
  return new Date(parsed + days * 86400000).toISOString().slice(0, 10);
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  try {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  } catch {
    // The export itself already succeeded and is audited; a download-trigger failure must not be reported as an export failure.
  }
}

export function AuditPage({ query }: { query: RouteQuery }) {
  const { handleSessionError } = useAuth();
  const targetType = parseEnumParam<TargetTypeFilter>(query, 'targetType', TARGET_TYPES, 'ALL');
  const actorType = parseEnumParam<ActorTypeFilter>(query, 'actorType', ACTOR_TYPES, 'ALL');
  const actorId = parseUuidParam(query, 'actorId') ?? '';
  const action = query.action?.trim() ?? '';
  const keyword = query.keyword?.trim() ?? '';
  const from = parseDateParam(query, 'from');
  const to = parseDateParam(query, 'to');
  const pages = parsePageCount(query);

  const [actorInput, setActorInput] = useState(actorId);
  const [actionInput, setActionInput] = useState(action);
  const [keywordInput, setKeywordInput] = useState(keyword);
  useEffect(() => setActorInput(actorId), [actorId]);
  useEffect(() => setActionInput(action), [action]);
  useEffect(() => setKeywordInput(keyword), [keyword]);

  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const filters: AuditFilters = {
    ...(targetType === 'ALL' ? {} : { targetType }),
    ...(actorType === 'ALL' ? {} : { actorType }),
    ...(actorId ? { actorId } : {}),
    ...(action ? { action } : {}),
    ...(keyword ? { keyword } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };

  const list = useCursorList<AuditLogItem, AuditFilters>({
    filterKey: `audit|${targetType}|${actorType}|${actorId}|${action}|${keyword}|${from}|${to}`,
    filters,
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit, ...rest }) =>
      adminApi.listAuditLogs({
        ...rest,
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '审计日志加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多审计日志失败，请重试',
  });

  const buildQuery = (overrides: Record<string, string | undefined> = {}) => ({
    targetType: targetType === 'ALL' ? undefined : targetType,
    actorType: actorType === 'ALL' ? undefined : actorType,
    actorId: actorId || undefined,
    action: action || undefined,
    keyword: keyword || undefined,
    from: from || undefined,
    to: to || undefined,
    ...overrides,
  });

  const applyFilters = (next: {
    targetType?: TargetTypeFilter;
    actorType?: ActorTypeFilter;
    actorId?: string;
    action?: string;
    keyword?: string;
    from?: string;
    to?: string;
  }) => {
    const nextTarget = next.targetType ?? targetType;
    const nextActorType = next.actorType ?? actorType;
    const nextActorRaw = (next.actorId ?? actorInput).trim().toLowerCase();
    const nextActor = parseUuidParam({ actorId: nextActorRaw }, 'actorId') ?? '';
    const nextAction = (next.action ?? actionInput).trim();
    const nextKeyword = (next.keyword ?? keywordInput).trim();
    const nextFrom = next.from ?? from;
    const nextTo = next.to ?? to;
    navigate('/audit', {
      targetType: nextTarget === 'ALL' ? undefined : nextTarget,
      actorType: nextActorType === 'ALL' ? undefined : nextActorType,
      actorId: nextActor || undefined,
      action: nextAction || undefined,
      keyword: nextKeyword || undefined,
      from: nextFrom || undefined,
      to: nextTo || undefined,
      pages: undefined,
    });
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      navigate('/audit', buildQuery({ pages: loaded > 1 ? String(loaded) : undefined }), {
        replace: true,
      });
    }
  };

  const exportTo = to || shanghaiDate(0);
  const exportFrom = from || shiftDate(exportTo, -6);
  const exportSpan = spanDays(exportFrom, exportTo);

  const performExport = async () => {
    if (exporting) {
      return;
    }
    setExporting(true);
    setExportFeedback(null);
    try {
      const params: AuditExportParams = {
        ...(targetType === 'ALL' ? {} : { targetType }),
        ...(actorType === 'ALL' ? {} : { actorType }),
        ...(actorId ? { actorId } : {}),
        ...(action ? { action } : {}),
        ...(keyword ? { keyword } : {}),
        from: exportFrom,
        to: exportTo,
      };
      const { filename, blob } = await adminApi.exportAuditLogs(params);
      triggerBlobDownload(filename, blob);
      setExportFeedback({
        type: 'success',
        text: `已导出 ${exportFrom} 至 ${exportTo} 的审计日志（${filename}），并已记录 AUDIT_LOG_EXPORTED 审计。`,
      });
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setExportFeedback({
        type: 'error',
        text: formatAdminError(error, '导出审计日志失败，请稍后重试'),
      });
    } finally {
      setExporting(false);
    }
  };

  const requestExport = () => {
    if (exporting) {
      return;
    }
    if (exportSpan === null) {
      setExportFeedback({ type: 'error', text: '导出日期区间不合法：起始日期不能晚于截止日期' });
      return;
    }
    if (exportSpan > MAX_EXPORT_DAYS) {
      setExportFeedback({
        type: 'error',
        text: `导出区间最多 ${MAX_EXPORT_DAYS} 个自然日，当前为 ${exportSpan} 天，请缩小日期范围`,
      });
      return;
    }
    Modal.confirm({
      title: '确认导出审计日志 CSV？',
      content: (
        <div>
          <p>
            导出区间：{exportFrom} 至 {exportTo}（上海自然日，共 {exportSpan} 天）；命中行数上限 5000 行，超出将提示缩小范围且不会截断。
          </p>
          <p>
            导出内容与当前筛选一致；CSV 为纯文本并中和公式注入。导出成功会写入一条 AUDIT_LOG_EXPORTED 审计留痕，且每次导出计入限流（10 次/分钟）。
          </p>
        </div>
      ),
      okText: '确认导出',
      cancelText: '取消',
      onOk: () => performExport(),
    });
  };

  const columns: TableColumnsType<AuditLogItem> = [
    { title: '时间 / 日志 ID', key: 'time', width: 175, render: (_, r) => <Space direction="vertical" size={2}><Text>{formatAdminTime(r.createdAt)}</Text><Text className="mono-small">#{r.id}</Text></Space> },
    { title: '操作者 Actor', key: 'actor', width: 230, render: (_, r) => <Space direction="vertical" size={2}><Tag color={r.actorType === 'ADMIN' ? 'blue' : 'default'}>{r.actorType}</Tag><Text className="mono-small">{r.actorId}</Text></Space> },
    { title: '动作 Action', dataIndex: 'action', key: 'action', width: 220, render: (value: string) => <Tag>{value}</Tag> },
    { title: '目标 Target', key: 'target', width: 230, render: (_, r) => <Space direction="vertical" size={2}><Text strong>{r.targetType}</Text><Text className="mono-small">{r.targetId}</Text></Space> },
    { title: '请求编号 Request ID', dataIndex: 'requestId', key: 'requestId', width: 210, render: (value: string | null) => <Text className="mono-small">{value ?? '—'}</Text> },
    { title: 'Metadata 摘要（纯文本，只读）', key: 'metadata', render: (_, r) => <Paragraph className="table-paragraph audit-metadata" ellipsis={{ rows: 5, expandable: true, symbol: '展开' }}>{metadataSummary(r.metadata)}</Paragraph> },
  ];

  const actorIdInvalid =
    actorInput.trim().length > 0 &&
    !parseUuidParam({ actorId: actorInput.trim().toLowerCase() }, 'actorId');

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">审计日志</h1>
            <p className="page-description">
              只读查询运营操作留痕，可按目标类型、操作者、动作、关键词与日期（上海自然日）筛选，并导出当前筛选结果 CSV。日志不提供编辑或删除；所有字段与操作摘要均按纯文本显示，外部链接不可点击。
            </p>
          </div>
          <Space wrap>
            <Select aria-label="审计目标类型筛选" value={targetType} onChange={(value: TargetTypeFilter) => applyFilters({ targetType: value })} style={{ width: 190 }} options={TARGET_TYPES.map((value) => ({ value, label: value === 'ALL' ? '全部目标类型' : value }))} />
            <Select aria-label="操作者类型筛选" value={actorType} onChange={(value: ActorTypeFilter) => applyFilters({ actorType: value })} style={{ width: 150 }} options={ACTOR_TYPES.map((value) => ({ value, label: value === 'ALL' ? '全部操作者类型' : value }))} />
            <Button onClick={list.refresh} loading={list.loading}>刷新日志</Button>
            <Button type="primary" onClick={requestExport} loading={exporting}>导出 CSV</Button>
          </Space>
        </div>
        <Space wrap style={{ marginTop: 12 }}>
          <Input.Search
            aria-label="按操作者 ID 筛选"
            placeholder="操作者 UUID（完整 36 位）"
            allowClear
            value={actorInput}
            onChange={(event) => setActorInput(event.target.value)}
            onSearch={(value) => applyFilters({ actorId: value })}
            style={{ width: 300 }}
          />
          <Input.Search
            aria-label="按动作筛选"
            placeholder="动作精确匹配（如 USER_BANNED）"
            allowClear
            maxLength={64}
            value={actionInput}
            onChange={(event) => setActionInput(event.target.value)}
            onSearch={(value) => applyFilters({ action: value })}
            style={{ width: 260 }}
          />
          <Input.Search
            aria-label="搜索审计关键词"
            placeholder="关键词（目标 ID / 动作 / 请求编号 / metadata）"
            allowClear
            maxLength={40}
            value={keywordInput}
            onChange={(event) => setKeywordInput(event.target.value)}
            onSearch={(value) => applyFilters({ keyword: value })}
            style={{ width: 340 }}
          />
        </Space>
        <Space wrap style={{ marginTop: 12 }} align="center">
          <label className="form-label filter-inline-label" htmlFor="audit-from">起始日期</label>
          <input
            id="audit-from"
            type="date"
            className="native-input filter-date"
            value={from}
            onChange={(event) => applyFilters({ from: event.target.value })}
            aria-label="审计起始日期"
          />
          <label className="form-label filter-inline-label" htmlFor="audit-to">截止日期</label>
          <input
            id="audit-to"
            type="date"
            className="native-input filter-date"
            value={to}
            onChange={(event) => applyFilters({ to: event.target.value })}
            aria-label="审计截止日期"
          />
          <Button onClick={() => navigate('/audit', {})}>重置筛选</Button>
          {actorIdInvalid && <Text type="danger">操作者 ID 需为完整 UUID，未应用该筛选</Text>}
        </Space>
        <Paragraph className="overview-meta">
          <Text type="secondary">
            排序：日志 ID 倒序（最新在前）；分页：加载更多。
            {from || to
              ? ` 日期筛选：${from || '不限'} 至 ${to || '不限'}（上海自然日）。`
              : ' 未设置日期筛选时，导出默认使用最近 7 天。'}
          </Text>
        </Paragraph>
      </Card>
      {exportFeedback && (
        <Alert
          type={exportFeedback.type}
          showIcon
          message={exportFeedback.text}
          closable
          onClose={() => setExportFeedback(null)}
        />
      )}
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
