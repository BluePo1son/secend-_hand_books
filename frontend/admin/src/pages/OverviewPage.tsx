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

const TREND_SERIES = [
  { key: 'newUsers', label: '新增用户', color: '#157a5d' },
  { key: 'newListings', label: '新增书目', color: '#bf8a3d' },
  { key: 'newReservations', label: '新增预约', color: '#4c7896' },
  { key: 'completedReservations', label: '完成预约', color: '#96698a' },
] as const;

type TrendKey = (typeof TREND_SERIES)[number]['key'];

function Metric({
  label,
  value,
  primary = false,
}: {
  label: string;
  value: number;
  primary?: boolean;
}) {
  return (
    <div className={primary ? 'metric-item metric-item-primary' : 'metric-item'}>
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

function shortDate(date: string) {
  const parts = date.split('-');
  if (parts.length !== 3) {
    return date;
  }
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

function TrendChart({ trend }: { trend: AdminOverviewTrendPoint[] }) {
  if (trend.length === 0) {
    return null;
  }
  const width = 920;
  const height = 248;
  const padding = { top: 16, right: 18, bottom: 32, left: 42 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;
  const rawMax = Math.max(
    1,
    ...trend.flatMap((point) => TREND_SERIES.map((series) => point[series.key as TrendKey])),
  );
  const yMax = Math.max(4, Math.ceil(rawMax / 4) * 4);
  const ticks = [0, yMax / 4, yMax / 2, (yMax * 3) / 4, yMax];
  const stepX = trend.length > 1 ? innerWidth / (trend.length - 1) : 0;
  const xAt = (index: number) =>
    trend.length > 1 ? padding.left + index * stepX : padding.left + innerWidth / 2;
  const yAt = (value: number) => padding.top + innerHeight - (value / yMax) * innerHeight;
  const labelEvery = Math.max(1, Math.ceil(trend.length / 8));
  const lastShown = Math.floor((trend.length - 1) / labelEvery) * labelEvery;
  const showDots = trend.length <= 31;

  return (
    <div className="trend-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="按日趋势折线图"
      >
        {ticks.map((tick) => {
          const y = yAt(tick);
          return (
            <g key={tick}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={y}
                y2={y}
                stroke={tick === 0 ? '#dfe5df' : '#eef1ed'}
                strokeWidth="1"
              />
              <text
                x={padding.left - 10}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#98a49f"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {trend.map((point, index) => {
          const isLast = index === trend.length - 1;
          const showLabel =
            index % labelEvery === 0 ||
            (isLast &&
              trend.length - 1 - lastShown >= Math.max(1, Math.floor(labelEvery / 2)));
          if (!showLabel) {
            return null;
          }
          return (
            <text
              key={point.date}
              x={xAt(index)}
              y={height - 8}
              textAnchor={index === 0 ? 'start' : isLast ? 'end' : 'middle'}
              fontSize="11"
              fill="#8c9a94"
            >
              {shortDate(point.date)}
            </text>
          );
        })}

        {TREND_SERIES.map((series) => {
          const points = trend.map(
            (point, index) => `${xAt(index).toFixed(1)},${yAt(point[series.key]).toFixed(1)}`,
          );
          return (
            <g key={series.key}>
              <polyline
                points={points.join(' ')}
                fill="none"
                stroke={series.color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {showDots &&
                trend.map((point, index) => (
                  <circle
                    key={point.date}
                    cx={xAt(index)}
                    cy={yAt(point[series.key])}
                    r="2.8"
                    fill="#ffffff"
                    stroke={series.color}
                    strokeWidth="1.8"
                  >
                    <title>
                      {`${point.date} · ${series.label} ${point[series.key]}`}
                    </title>
                  </circle>
                ))}
            </g>
          );
        })}
      </svg>
    </div>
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
      <Card className="page-card overview-hero">
        <div className="page-heading-row">
          <div className="page-heading-copy">
            <span className="page-eyebrow">OVERVIEW</span>
            <h1 className="page-heading">运营总览</h1>
            <p className="page-description">
              展示真实运行指标与待办：当前快照为全量实时统计，趋势按上海自然日聚合（UTC+8）。统计口径以 Phase 2 API 合同为准，不提供缓存或预估数据。
            </p>
          </div>
          <Space wrap className="page-heading-actions">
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
          <Card className="page-card todo-panel">
            <div className="todo-panel-head">
              <div className="metric-card-title">待办队列</div>
              <span className="todo-panel-hint">优先处理以下待办，保持审核与处置时效</span>
            </div>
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
              <Metric label="用户总数" value={overview.totals.users.total} primary />
              <Metric label="正常" value={overview.totals.users.active} />
              <Metric label="已封禁" value={overview.totals.users.banned} />
              <Metric label="已认证" value={overview.totals.users.verified} />
              <Metric label="认证待审用户" value={overview.totals.users.pendingVerification} />
              <Metric label="区间新增" value={overview.totals.users.newInRange} />
            </MetricCard>
            <MetricCard title="书目" hint="含已移除与强制下架">
              <Metric label="书目总数" value={overview.totals.listings.total} primary />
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
              <Metric label="预约总数" value={overview.totals.reservations.total} primary />
              <Metric label="待确认" value={overview.totals.reservations.pendingConfirmation} />
              <Metric label="已确认" value={overview.totals.reservations.confirmed} />
              <Metric label="已完成" value={overview.totals.reservations.completed} />
              <Metric label="已拒绝" value={overview.totals.reservations.rejected} />
              <Metric label="已取消" value={overview.totals.reservations.cancelled} />
              <Metric label="已过期" value={overview.totals.reservations.expired} />
              <Metric label="区间新增" value={overview.totals.reservations.newInRange} />
            </MetricCard>
            <MetricCard title="举报与申诉" hint="未决含 OPEN/IN_REVIEW、SUBMITTED/UNDER_REVIEW">
              <Metric label="待处理举报" value={overview.totals.reports.open} primary />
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
              <Metric
                label="生效 · 强制下架"
                value={overview.totals.enforcementCases.activeForceDelist}
                primary
              />
              <Metric
                label="生效 · 永久移除"
                value={overview.totals.enforcementCases.activePermanentRemove}
              />
              <Metric label="已撤销" value={overview.totals.enforcementCases.revoked} />
            </MetricCard>
          </div>

          <Card className="page-card table-card trend-card">
            <div className="trend-panel-head">
              <div>
                <div className="metric-card-title">
                  按日趋势（{overview.range.from} 至 {overview.range.to}）
                </div>
                <div className="metric-card-hint">按上海自然日聚合，纵轴为当日条数</div>
              </div>
              <div className="trend-legend" aria-hidden="true">
                {TREND_SERIES.map((series) => (
                  <span key={series.key} className="trend-legend-item">
                    <i style={{ background: series.color }} />
                    {series.label}
                  </span>
                ))}
              </div>
            </div>
            <TrendChart trend={overview.trend} />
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
