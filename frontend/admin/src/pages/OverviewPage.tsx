import { Button, Card, Segmented, Space, Table, Tag, Typography, type TableColumnsType } from 'antd';
import { ErrorState, LoadingState } from '../components/AsyncState';
import { useLatestResource } from '../hooks/useLatestResource';
import { navigate, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type { AdminOverview, AdminOverviewTrendPoint } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminTime } from '../utils/format';
import { overviewRange } from '../utils/admin-query';
import { parseEnumParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const RANGE_VALUES = ['7', '30', '90'] as const;
type RangeValue = (typeof RANGE_VALUES)[number];

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="metric-item">
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
    </div>
  );
}

function MetricCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="page-card metric-card" size="small">
      <div className="metric-card-title">{title}</div>
      {hint && <div className="metric-card-hint">{hint}</div>}
      <div className="metric-grid">{children}</div>
    </Card>
  );
}

export function OverviewPage({ query }: { query: RouteQuery }) {
  const { handleSessionError } = useAuth();
  const range = parseEnumParam<RangeValue>(query, 'range', RANGE_VALUES, '7');
  const dates = overviewRange(range);
  const resource = useLatestResource<AdminOverview>({
    resourceKey: `overview:${range}`,
    load: () => adminApi.getOverview(dates),
    onSessionError: handleSessionError,
    fallbackMessage: '运营总览加载失败，请稍后重试',
  });

  const changeRange = (value: RangeValue) => {
    navigate('/overview', { range: value === '7' ? undefined : value });
  };

  const columns: TableColumnsType<AdminOverviewTrendPoint> = [
    { title: '日期（上海）', dataIndex: 'date', key: 'date', width: 120 },
    { title: '新增用户', dataIndex: 'newUsers', key: 'newUsers', width: 100 },
    { title: '新增书目', dataIndex: 'newListings', key: 'newListings', width: 100 },
    { title: '新增预约', dataIndex: 'newReservations', key: 'newReservations', width: 100 },
    { title: '完成预约', dataIndex: 'completedReservations', key: 'completedReservations', width: 100 },
    { title: '新增举报', dataIndex: 'newReports', key: 'newReports', width: 100 },
    { title: '处理举报', dataIndex: 'resolvedReports', key: 'resolvedReports', width: 100 },
    { title: '复核申诉', dataIndex: 'decidedAppeals', key: 'decidedAppeals', width: 100 },
  ];

  const overview = resource.data;

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">运营总览</h1>
            <p className="page-description">
              展示真实运行指标与待办：当前快照为全量实时统计，趋势按上海自然日聚合（UTC+8）。统计口径以 Phase 2 API 合同为准，不提供缓存或预估数据。
            </p>
          </div>
          <Space wrap>
            <Segmented<RangeValue>
              aria-label="统计区间"
              value={range}
              onChange={changeRange}
              options={[
                { label: '最近 7 天', value: '7' },
                { label: '最近 30 天', value: '30' },
                { label: '最近 90 天', value: '90' },
              ]}
            />
            <Button onClick={resource.refresh} loading={resource.loading}>
              刷新数据
            </Button>
          </Space>
        </div>
        {overview && (
          <Paragraph className="overview-meta">
            <Text type="secondary">
              统计区间：{overview.range.from} 至 {overview.range.to}（{overview.timezone}）；生成时间：
              {formatAdminTime(overview.generatedAt)}
            </Text>
          </Paragraph>
        )}
      </Card>

      {resource.error && !resource.loading ? (
        <ErrorState title="运营总览加载失败" message={resource.error} onRetry={resource.refresh} />
      ) : resource.loading && !overview ? (
        <Card className="page-card">
          <LoadingState description="正在加载运营总览…" />
        </Card>
      ) : overview ? (
        <>
          <Card className="page-card">
            <div className="metric-card-title">待办队列</div>
            <div className="todo-grid">
              <button
                type="button"
                className="todo-card"
                onClick={() => navigate('/verifications', { status: 'PENDING' })}
              >
                <span className="todo-label">待审认证</span>
                <span className="todo-value">{overview.todos.pendingVerifications}</span>
                <span className="todo-hint">前往认证审核 →</span>
              </button>
              <button
                type="button"
                className="todo-card"
                onClick={() => navigate('/reports', { status: 'OPEN' })}
              >
                <span className="todo-label">未决举报</span>
                <span className="todo-value">{overview.todos.openReports}</span>
                <span className="todo-hint">
                  {overview.todos.flaggedPendingReports > 0
                    ? `其中 ${overview.todos.flaggedPendingReports} 条建议优先复核 →`
                    : '前往举报与处置 →'}
                </span>
              </button>
              <button
                type="button"
                className="todo-card"
                onClick={() => navigate('/appeals', { status: 'SUBMITTED' })}
              >
                <span className="todo-label">待复核申诉</span>
                <span className="todo-value">{overview.todos.pendingAppeals}</span>
                <span className="todo-hint">前往申诉复核 →</span>
              </button>
            </div>
          </Card>

          <div className="metric-cards">
            <MetricCard title="用户" hint="当前全量快照 / 区间新增">
              <Metric label="用户总数" value={overview.totals.users.total} />
              <Metric label="正常" value={overview.totals.users.active} />
              <Metric label="已封禁" value={overview.totals.users.banned} />
              <Metric label="已认证" value={overview.totals.users.verified} />
              <Metric label="认证待审用户" value={overview.totals.users.pendingVerification} />
              <Metric label="区间新增" value={overview.totals.users.newInRange} />
            </MetricCard>
            <MetricCard title="书目" hint="含已移除与强制下架">
              <Metric label="书目总数" value={overview.totals.listings.total} />
              <Metric label="在售" value={overview.totals.listings.onSale} />
              <Metric label="预约待确认" value={overview.totals.listings.reservationPending} />
              <Metric label="已预约" value={overview.totals.listings.reserved} />
              <Metric label="已售出" value={overview.totals.listings.sold} />
              <Metric label="已下架" value={overview.totals.listings.delisted} />
              <Metric label="强制下架" value={overview.totals.listings.forceDelisted} />
              <Metric label="永久移除" value={overview.totals.listings.removed} />
              <Metric label="区间新增" value={overview.totals.listings.newInRange} />
            </MetricCard>
            <MetricCard title="预约" hint="按当前状态与区间新增">
              <Metric label="预约总数" value={overview.totals.reservations.total} />
              <Metric label="待确认" value={overview.totals.reservations.pendingConfirmation} />
              <Metric label="已确认" value={overview.totals.reservations.confirmed} />
              <Metric label="已完成" value={overview.totals.reservations.completed} />
              <Metric label="已拒绝" value={overview.totals.reservations.rejected} />
              <Metric label="已取消" value={overview.totals.reservations.cancelled} />
              <Metric label="已过期" value={overview.totals.reservations.expired} />
              <Metric label="区间新增" value={overview.totals.reservations.newInRange} />
            </MetricCard>
            <MetricCard title="举报与申诉" hint="未决含 OPEN/IN_REVIEW、SUBMITTED/UNDER_REVIEW">
              <Metric label="待处理举报" value={overview.totals.reports.open} />
              <Metric label="复核中举报" value={overview.totals.reports.inReview} />
              <Metric label="已处理举报" value={overview.totals.reports.resolved} />
              <Metric label="不成立举报" value={overview.totals.reports.dismissed} />
              <Metric label="未决且建议优先" value={overview.totals.reports.flaggedPending} />
              <Metric label="已提交申诉" value={overview.totals.appeals.submitted} />
              <Metric label="复核中申诉" value={overview.totals.appeals.underReview} />
              <Metric label="已通过申诉" value={overview.totals.appeals.accepted} />
              <Metric label="已驳回申诉" value={overview.totals.appeals.rejected} />
            </MetricCard>
            <MetricCard title="处置单" hint="当前生效与已撤销">
              <Metric label="生效 · 强制下架" value={overview.totals.enforcementCases.activeForceDelist} />
              <Metric label="生效 · 永久移除" value={overview.totals.enforcementCases.activePermanentRemove} />
              <Metric label="已撤销" value={overview.totals.enforcementCases.revoked} />
            </MetricCard>
          </div>

          <Card className="page-card table-card">
            <div className="metric-card-title">按日趋势（{overview.range.from} 至 {overview.range.to}）</div>
            <Table<AdminOverviewTrendPoint>
              rowKey="date"
              size="small"
              columns={columns}
              dataSource={overview.trend}
              loading={resource.loading}
              pagination={false}
              scroll={{ x: 860 }}
              footer={() => (
                <Text type="secondary">
                  说明：「完成预约」按预约状态 COMPLETED 且完成时间落在当日统计；书目无成交时间字段，因此不提供按日成交趋势。{' '}
                  <Tag>{overview.trend.length} 天</Tag>
                </Text>
              )}
            />
          </Card>
        </>
      ) : null}
    </Space>
  );
}
