import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { EmptyState, ErrorState, LoadingState } from '../components/AsyncState';
import { useCursorList } from '../hooks/useCursorList';
import { useLatestResource } from '../hooks/useLatestResource';
import { navigate, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type {
  AdminUserDetail,
  AdminUserItem,
  AdminUserStatus,
  VerificationStatus,
} from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminTime, verificationMethodLabel, verificationStatusLabel } from '../utils/format';
import { listingStatusLabel, userStatusLabel } from '../utils/admin-query';
import { parseEnumParam, parsePageCount, parseUuidParam } from '../utils/query';

const { Text, Paragraph } = Typography;
const STATUS_VALUES = ['ALL', 'ACTIVE', 'BANNED'] as const;
const VERIFICATION_VALUES = ['ALL', 'UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED'] as const;
type StatusFilter = (typeof STATUS_VALUES)[number];
type VerificationFilter = (typeof VERIFICATION_VALUES)[number];

type UserFilters = { q?: string; status?: AdminUserStatus; verification?: VerificationStatus };

function filterQuery(query: RouteQuery) {
  const pages = parsePageCount(query);
  return {
    q: query.q || undefined,
    status: query.status || undefined,
    verification: query.verification || undefined,
    ...(pages > 1 ? { pages: String(pages) } : {}),
  };
}

function UserDetailView({ query, id }: { query: RouteQuery; id: string }) {
  const { admin, handleSessionError } = useAuth();
  const resource = useLatestResource<AdminUserDetail>({
    resourceKey: `user:${id}`,
    load: () => adminApi.getAdminUser(id),
    onSessionError: handleSessionError,
    fallbackMessage: '用户详情加载失败，请稍后重试',
  });
  const back = () => navigate('/users', filterQuery(query));
  const detail = resource.data;

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">用户详情</h1>
            <p className="page-description">
              只读查看用户状态、认证摘要与处置/申诉记录；不展示认证原文、openid 或登录凭据。封禁/解封仍由超级管理员在账号治理页执行。
            </p>
          </div>
          <Space wrap>
            <Button onClick={back}>返回用户列表</Button>
            {admin?.role === 'SUPER_ADMIN' && (
              <Button
                type="primary"
                onClick={() => navigate('/enforcement', { id, source: 'search' })}
              >
                前往账号治理
              </Button>
            )}
          </Space>
        </div>
      </Card>

      {resource.error && !resource.loading ? (
        <ErrorState title="用户详情加载失败" message={resource.error} onRetry={resource.refresh} />
      ) : resource.loading && !detail ? (
        <Card className="page-card">
          <LoadingState description="正在加载用户详情…" />
        </Card>
      ) : detail ? (
        <>
          <Card className="page-card">
            <h2 className="section-heading">基本信息</h2>
            <div className="detail-grid">
              <div><span className="detail-label">用户 ID</span><span className="mono-small">{detail.id}</span></div>
              <div><span className="detail-label">昵称</span><span>{detail.nickname}</span></div>
              <div><span className="detail-label">脱敏学号</span><span>{detail.studentIdMasked ?? '—'}</span></div>
              <div>
                <span className="detail-label">账号状态</span>
                <span>
                  <Tag color={detail.status === 'ACTIVE' ? 'green' : 'red'}>
                    {userStatusLabel(detail.status)}
                  </Tag>
                </span>
              </div>
              <div>
                <span className="detail-label">认证状态</span>
                <span>
                  <Tag color={detail.campusVerificationStatus === 'VERIFIED' ? 'green' : 'default'}>
                    {verificationStatusLabel(detail.campusVerificationStatus)}
                  </Tag>
                  {detail.verifiedAt ? `（${formatAdminTime(detail.verifiedAt)}）` : ''}
                </span>
              </div>
              <div><span className="detail-label">注册时间</span><span>{formatAdminTime(detail.createdAt)}</span></div>
              <div><span className="detail-label">更新时间</span><span>{formatAdminTime(detail.updatedAt)}</span></div>
              <div><span className="detail-label">封禁时间</span><span>{formatAdminTime(detail.bannedAt)}</span></div>
              <div className="detail-wide"><span className="detail-label">封禁原因</span><span>{detail.bannedReason ?? '—'}</span></div>
            </div>
            <Alert
              className="governance-contract-note"
              type="info"
              showIcon
              message="历史封禁/解封记录"
              description="此处仅显示当前封禁状态；历史封禁与解封操作请前往审计日志按 targetType=USER、targetId=该用户 ID 查询。"
            />
          </Card>

          <Card className="page-card">
            <h2 className="section-heading">最近认证申请（不含说明原文）</h2>
            {detail.verification ? (
              <div className="detail-grid">
                <div><span className="detail-label">方式</span><span>{verificationMethodLabel(detail.verification.method)}</span></div>
                <div><span className="detail-label">状态</span><span>{verificationStatusLabel(detail.verification.status)}</span></div>
                <div><span className="detail-label">提交时间</span><span>{formatAdminTime(detail.verification.submittedAt)}</span></div>
                <div><span className="detail-label">审核时间</span><span>{formatAdminTime(detail.verification.reviewedAt)}</span></div>
                <div className="detail-wide"><span className="detail-label">驳回/处理说明</span><span>{detail.verification.decisionReason ?? '—'}</span></div>
              </div>
            ) : (
              <Text type="secondary">暂无认证申请记录</Text>
            )}
          </Card>

          <Card className="page-card">
            <h2 className="section-heading">统计摘要</h2>
            <div className="metric-grid">
              <div className="metric-item"><span className="metric-label">发布书目</span><span className="metric-value">{detail.counts.listings}</span></div>
              <div className="metric-item"><span className="metric-label">在售书目</span><span className="metric-value">{detail.counts.onSaleListings}</span></div>
              <div className="metric-item"><span className="metric-label">发起举报</span><span className="metric-value">{detail.counts.reportsMade}</span></div>
              <div className="metric-item"><span className="metric-label">被举报次数</span><span className="metric-value">{detail.counts.reportsAgainst}</span></div>
              <div className="metric-item"><span className="metric-label">发起申诉</span><span className="metric-value">{detail.counts.appealsMade}</span></div>
              <div className="metric-item"><span className="metric-label">作为买方预约</span><span className="metric-value">{detail.counts.reservationsAsBuyer}</span></div>
              <div className="metric-item"><span className="metric-label">作为卖方预约</span><span className="metric-value">{detail.counts.reservationsAsSeller}</span></div>
              <div className="metric-item"><span className="metric-label">生效处置单</span><span className="metric-value">{detail.counts.activeCases}</span></div>
            </div>
            <Paragraph className="overview-meta">
              <Text type="secondary">
                书目状态分布：
                {Object.entries(detail.counts.listingsByStatus)
                  .map(([key, value]) => `${listingStatusLabel(key)} ${value}`)
                  .join(' · ')}
              </Text>
            </Paragraph>
          </Card>

          <Card className="page-card table-card">
            <h2 className="section-heading">处置记录（最近 20 条）</h2>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detail.enforcementCases}
              locale={{ emptyText: <EmptyState description="暂无涉及该用户书目的处置记录" /> }}
              scroll={{ x: 900 }}
              columns={[
                { title: '处置单', key: 'id', width: 220, render: (_, row) => <Text className="mono-small">{row.id}</Text> },
                { title: '书目', key: 'listing', width: 220, render: (_, row) => <span>{row.listingTitle} <Text className="mono-small">{row.listingId}</Text></span> },
                { title: '类型', key: 'type', width: 110, render: (_, row) => (row.caseType === 'FORCE_DELIST' ? '强制下架' : '永久移除') },
                { title: '状态', key: 'status', width: 90, render: (_, row) => <Tag color={row.status === 'ACTIVE' ? 'red' : 'default'}>{row.status === 'ACTIVE' ? '生效' : '已撤销'}</Tag> },
                { title: '原因类别', dataIndex: 'reasonCode', key: 'reasonCode', width: 130 },
                { title: '创建时间', key: 'createdAt', width: 150, render: (_, row) => formatAdminTime(row.createdAt) },
                { title: '撤销时间', key: 'revokedAt', width: 150, render: (_, row) => formatAdminTime(row.revokedAt) },
              ]}
            />
          </Card>

          <Card className="page-card table-card">
            <h2 className="section-heading">申诉记录（最近 20 条）</h2>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detail.appeals}
              locale={{ emptyText: <EmptyState description="该用户暂无申诉记录" /> }}
              scroll={{ x: 760 }}
              columns={[
                { title: '申诉 ID', key: 'id', width: 220, render: (_, row) => <Text className="mono-small">{row.id}</Text> },
                { title: '处置单 ID', key: 'caseId', width: 220, render: (_, row) => <Text className="mono-small">{row.caseId}</Text> },
                { title: '状态', dataIndex: 'status', key: 'status', width: 110, render: (value: string) => <Tag>{value}</Tag> },
                { title: '提交时间', key: 'createdAt', width: 150, render: (_, row) => formatAdminTime(row.createdAt) },
                { title: '决定时间', key: 'decidedAt', width: 150, render: (_, row) => formatAdminTime(row.decidedAt) },
              ]}
            />
          </Card>
        </>
      ) : null}
    </Space>
  );
}

function UserListView({ query }: { query: RouteQuery }) {
  const { handleSessionError } = useAuth();
  const q = query.q ?? '';
  const status = parseEnumParam<StatusFilter>(query, 'status', STATUS_VALUES, 'ALL');
  const verification = parseEnumParam<VerificationFilter>(
    query,
    'verification',
    VERIFICATION_VALUES,
    'ALL',
  );
  const pages = parsePageCount(query);
  const [qInput, setQInput] = useState(q);
  useEffect(() => setQInput(q), [q]);

  const filters: UserFilters = {
    ...(q ? { q } : {}),
    ...(status !== 'ALL' ? { status } : {}),
    ...(verification !== 'ALL' ? { verification } : {}),
  };
  const list = useCursorList<AdminUserItem, UserFilters>({
    filterKey: `users|${q}|${status}|${verification}`,
    filters,
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit, ...rest }) =>
      adminApi.listAdminUsers({
        ...rest,
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '用户列表加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多用户失败，请重试',
  });

  const buildQuery = (overrides: Record<string, string | undefined> = {}) => ({
    q: q || undefined,
    status: status === 'ALL' ? undefined : status,
    verification: verification === 'ALL' ? undefined : verification,
    pages: pages > 1 ? String(pages) : undefined,
    ...overrides,
  });

  const applyFilters = (next: {
    q?: string;
    status?: StatusFilter;
    verification?: VerificationFilter;
  }) => {
    navigate(
      '/users',
      buildQuery({
        q: (next.q ?? qInput).trim() || undefined,
        status: (next.status ?? status) === 'ALL' ? undefined : (next.status ?? status),
        verification:
          (next.verification ?? verification) === 'ALL'
            ? undefined
            : (next.verification ?? verification),
        pages: undefined,
      }),
    );
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      navigate(
        '/users',
        buildQuery({ pages: loaded > 1 ? String(loaded) : undefined }),
        { replace: true },
      );
    }
  };

  const columns: TableColumnsType<AdminUserItem> = [
    {
      title: '用户',
      key: 'user',
      width: 250,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.nickname}</Text>
          <Text className="mono-small">{row.id}</Text>
          <Text type="secondary">{row.studentIdMasked ?? '—'}</Text>
        </Space>
      ),
    },
    {
      title: '账号状态',
      key: 'status',
      width: 110,
      render: (_, row) => (
        <Tag color={row.status === 'ACTIVE' ? 'green' : 'red'}>{userStatusLabel(row.status)}</Tag>
      ),
    },
    {
      title: '认证',
      key: 'verification',
      width: 120,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Tag color={row.campusVerificationStatus === 'VERIFIED' ? 'green' : 'default'}>
            {verificationStatusLabel(row.campusVerificationStatus)}
          </Tag>
          <Text type="secondary">{formatAdminTime(row.verifiedAt)}</Text>
        </Space>
      ),
    },
    {
      title: '封禁信息',
      key: 'ban',
      width: 210,
      render: (_, row) =>
        row.bannedAt ? (
          <Space direction="vertical" size={2}>
            <Text>{formatAdminTime(row.bannedAt)}</Text>
            <Paragraph className="table-paragraph" ellipsis={{ rows: 2 }}>
              {row.bannedReason ?? '—'}
            </Paragraph>
          </Space>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    {
      title: '统计（书目/在售/举报/被举报/申诉）',
      key: 'counts',
      width: 230,
      render: (_, row) => (
        <Text>
          {row.counts.listings} / {row.counts.onSaleListings} / {row.counts.reportsMade} /{' '}
          {row.counts.reportsAgainst} / {row.counts.appealsMade}
        </Text>
      ),
    },
    {
      title: '注册时间',
      key: 'createdAt',
      width: 150,
      render: (_, row) => formatAdminTime(row.createdAt),
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 100,
      render: (_, row) => (
        <Button size="small" onClick={() => navigate('/users', buildQuery({ id: row.id }))}>
          查看详情
        </Button>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">用户管理</h1>
            <p className="page-description">
              只读检索用户并按昵称、脱敏学号或精确用户 ID 定位；完整学号未在库中明文保存，无法反查。封禁/解封与申诉恢复仍由超级管理员在账号治理页执行。
            </p>
          </div>
          <Space wrap>
            <Input.Search
              aria-label="搜索用户"
              placeholder="昵称 / 脱敏学号 / 用户 ID"
              allowClear
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              onSearch={(value) => applyFilters({ q: value })}
              style={{ width: 280 }}
            />
            <Select<StatusFilter>
              aria-label="账号状态筛选"
              value={status}
              onChange={(value) => applyFilters({ status: value })}
              style={{ width: 140 }}
              options={[
                { value: 'ALL', label: '全部账号状态' },
                { value: 'ACTIVE', label: '正常' },
                { value: 'BANNED', label: '已封禁' },
              ]}
            />
            <Select<VerificationFilter>
              aria-label="认证状态筛选"
              value={verification}
              onChange={(value) => applyFilters({ verification: value })}
              style={{ width: 150 }}
              options={[
                { value: 'ALL', label: '全部认证状态' },
                { value: 'UNVERIFIED', label: '未认证' },
                { value: 'PENDING', label: '待审核' },
                { value: 'VERIFIED', label: '已通过' },
                { value: 'REJECTED', label: '已驳回' },
              ]}
            />
            <Button onClick={list.refresh} loading={list.loading}>
              刷新列表
            </Button>
          </Space>
        </div>
        <Paragraph className="overview-meta">
          <Text type="secondary">
            {list.total !== null ? `共 ${list.total} 位用户，` : ''}当前已加载 {list.items.length} 条；
            排序：注册时间倒序。
          </Text>
        </Paragraph>
      </Card>

      {list.loadMoreError && (
        <ErrorState
          title="加载更多失败"
          message={list.loadMoreError}
          onRetry={() => void loadMore()}
          retryText="重试加载更多"
        />
      )}
      {list.loadError && !list.loading ? (
        <ErrorState title="用户列表加载失败" message={list.loadError} onRetry={list.refresh} />
      ) : (
        <Card className="page-card table-card">
          <Table<AdminUserItem>
            rowKey="id"
            columns={columns}
            dataSource={list.items}
            loading={list.loading}
            pagination={false}
            scroll={{ x: 1200 }}
            locale={{
              emptyText: list.loading ? (
                <LoadingState description="正在加载用户…" />
              ) : (
                <EmptyState description="当前筛选条件下暂无用户" />
              ),
            }}
          />
          {list.nextCursor && (
            <div className="pagination-footer">
              <Button
                onClick={() => void loadMore()}
                loading={list.loadingMore}
                disabled={list.loadingMore || list.loading}
              >
                加载更多
              </Button>
            </div>
          )}
        </Card>
      )}
      {list.loadingMore && <Alert type="info" showIcon message="正在加载下一页用户…" />}
    </Space>
  );
}

export function UsersPage({ query }: { query: RouteQuery }) {
  const detailId = parseUuidParam(query, 'id');
  return detailId ? <UserDetailView query={query} id={detailId} /> : <UserListView query={query} />;
}
