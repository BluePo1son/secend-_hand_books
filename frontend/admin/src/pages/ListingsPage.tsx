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
  AdminListingCase,
  AdminListingDetail,
  AdminListingItem,
  AdminListingReportRow,
  AdminListingReservationRow,
  AdminListingStatus,
  AdminListingCategory,
} from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminTime, verificationStatusLabel } from '../utils/format';
import {
  CANCEL_ACTOR_LABELS,
  LISTING_STATUS_LABELS,
  LISTING_STATUS_COLORS,
  RESERVATION_STATUS_COLORS,
  conditionLabel,
  formatYuan,
  listingCategoryLabel,
  listingStatusLabel,
  reservationStatusLabel,
  userStatusLabel,
} from '../utils/admin-query';
import { parseEnumParam, parsePageCount, parseUuidParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const STATUS_VALUES = ['ALL', 'ON_SALE', 'RESERVATION_PENDING', 'RESERVED', 'SOLD', 'DELISTED', 'FORCE_DELISTED', 'REMOVED'] as const;
const CATEGORY_VALUES = ['ALL', 'TEXTBOOK', 'EXAM_PREP', 'LITERATURE', 'REFERENCE'] as const;
type StatusFilter = (typeof STATUS_VALUES)[number];
type CategoryFilter = (typeof CATEGORY_VALUES)[number];

type ListingFilters = {
  q?: string;
  status?: AdminListingStatus;
  category?: AdminListingCategory;
  sellerId?: string;
  from?: string;
  to?: string;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDateParam(query: RouteQuery, key: string): string | undefined {
  const value = query[key]?.trim();
  return value && DATE_PATTERN.test(value) ? value : undefined;
}

function listingQuery(query: RouteQuery) {
  const pages = parsePageCount(query);
  return {
    q: query.q || undefined,
    status: query.status || undefined,
    category: query.category || undefined,
    sellerId: query.sellerId || undefined,
    from: query.from || undefined,
    to: query.to || undefined,
    ...(pages > 1 ? { pages: String(pages) } : {}),
  };
}

function CaseTypeTag({ caseType }: { caseType: AdminListingCase['caseType'] }) {
  return (
    <Tag color={caseType === 'PERMANENT_REMOVE' ? 'red' : 'orange'}>
      {caseType === 'PERMANENT_REMOVE' ? '永久移除' : '强制下架'}
    </Tag>
  );
}

function ListingDetailView({ query, id }: { query: RouteQuery; id: string }) {
  const { handleSessionError } = useAuth();
  const resource = useLatestResource<AdminListingDetail>({
    resourceKey: `listing:${id}`,
    load: () => adminApi.getAdminListing(id),
    onSessionError: handleSessionError,
    fallbackMessage: '书目详情加载失败，请稍后重试',
  });
  const detail = resource.data;

  const caseColumns: TableColumnsType<AdminListingCase> = [
    { title: '处置单', key: 'id', width: 220, render: (_, row) => <Text className="mono-small">{row.id}</Text> },
    { title: '类型', key: 'type', width: 100, render: (_, row) => <CaseTypeTag caseType={row.caseType} /> },
    {
      title: '状态',
      key: 'status',
      width: 90,
      render: (_, row) => (
        <Tag color={row.status === 'ACTIVE' ? 'red' : 'default'}>{row.status === 'ACTIVE' ? '生效' : '已撤销'}</Tag>
      ),
    },
    { title: '原因类别', dataIndex: 'reasonCode', key: 'reasonCode', width: 130 },
    {
      title: '原因说明',
      dataIndex: 'reasonDetail',
      key: 'reasonDetail',
      width: 240,
      render: (value: string) => (
        <Paragraph className="table-paragraph" ellipsis={{ rows: 2, expandable: true, symbol: '展开' }}>
          {value}
        </Paragraph>
      ),
    },
    { title: '创建时间', key: 'createdAt', width: 150, render: (_, row) => formatAdminTime(row.createdAt) },
    { title: '撤销时间', key: 'revokedAt', width: 150, render: (_, row) => formatAdminTime(row.revokedAt) },
  ];

  const reservationColumns: TableColumnsType<AdminListingReservationRow> = [
    { title: '预约', key: 'id', width: 220, render: (_, row) => <Text className="mono-small">{row.id}</Text> },
    {
      title: '状态',
      key: 'status',
      width: 120,
      render: (_, row) => (
        <Tag color={RESERVATION_STATUS_COLORS[row.status]}>{reservationStatusLabel(row.status)}</Tag>
      ),
    },
    { title: '买家', key: 'buyer', width: 170, render: (_, row) => <span>{row.buyer.nickname} <Text className="mono-small">{row.buyer.id}</Text></span> },
    {
      title: '面交时段',
      key: 'slot',
      width: 210,
      render: (_, row) => `${formatAdminTime(row.slotStart)} – ${formatAdminTime(row.slotEnd)}`,
    },
    { title: '地点快照', dataIndex: 'locationNameSnapshot', key: 'location', width: 150 },
    { title: '创建时间', key: 'createdAt', width: 150, render: (_, row) => formatAdminTime(row.createdAt) },
    {
      title: '取消/完成',
      key: 'closed',
      width: 180,
      render: (_, row) =>
        row.cancelledAt
          ? `${formatAdminTime(row.cancelledAt)}${row.cancelledBy ? ` · ${CANCEL_ACTOR_LABELS[row.cancelledBy] ?? row.cancelledBy}` : ''}`
          : row.completedAt
            ? `完成于 ${formatAdminTime(row.completedAt)}`
            : '—',
    },
  ];

  const reportColumns: TableColumnsType<AdminListingReportRow> = [
    { title: '举报', key: 'id', width: 220, render: (_, row) => <Text className="mono-small">{row.id}</Text> },
    { title: '原因类别', dataIndex: 'reasonCode', key: 'reasonCode', width: 140 },
    { title: '状态', dataIndex: 'status', key: 'status', width: 110, render: (value: string) => <Tag>{value}</Tag> },
    { title: '内容扫描', dataIndex: 'scanStatus', key: 'scanStatus', width: 110, render: (value: string) => <Tag>{value}</Tag> },
    { title: '提交时间', key: 'createdAt', width: 150, render: (_, row) => formatAdminTime(row.createdAt) },
    { title: '处理时间', key: 'handledAt', width: 150, render: (_, row) => formatAdminTime(row.handledAt) },
  ];

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">书目详情</h1>
            <p className="page-description">
              只读查看书目信息、卖家摘要、实拍图与最近 20 条处置/预约/举报记录；本页不提供新的处置入口，处置请前往举报与处置或申诉复核。
            </p>
          </div>
          <Space wrap>
            <Button onClick={() => navigate('/listings', listingQuery(query))}>返回书目列表</Button>
            <Button onClick={() => navigate('/reports')}>前往举报与处置</Button>
            <Button onClick={() => navigate('/appeals')}>前往申诉复核</Button>
          </Space>
        </div>
      </Card>

      {resource.error && !resource.loading ? (
        <ErrorState title="书目详情加载失败" message={resource.error} onRetry={resource.refresh} />
      ) : resource.loading && !detail ? (
        <Card className="page-card">
          <LoadingState description="正在加载书目详情…" />
        </Card>
      ) : detail ? (
        <>
          <Card className="page-card">
            <h2 className="section-heading">基本信息</h2>
            <div className="detail-grid">
              <div><span className="detail-label">书目 ID</span><span className="mono-small">{detail.id}</span></div>
              <div><span className="detail-label">书名</span><span>{detail.title}</span></div>
              <div><span className="detail-label">分类</span><span>{listingCategoryLabel(detail.category)}</span></div>
              <div><span className="detail-label">成色</span><span>{conditionLabel(detail.conditionLevel)}</span></div>
              <div><span className="detail-label">售价</span><span>{formatYuan(detail.priceCents)}</span></div>
              <div><span className="detail-label">原价</span><span>{formatYuan(detail.originalPriceCents)}</span></div>
              <div>
                <span className="detail-label">状态</span>
                <span>
                  <Tag color={LISTING_STATUS_COLORS[detail.status]}>{listingStatusLabel(detail.status)}</Tag>
                </span>
              </div>
              <div><span className="detail-label">封面来源</span><span>{detail.coverSource === 'SELLER' ? '卖家实拍' : '平台书封'}</span></div>
              <div><span className="detail-label">实拍图数量</span><span>{detail.imageCount}</span></div>
              <div><span className="detail-label">创建时间</span><span>{formatAdminTime(detail.createdAt)}</span></div>
              <div><span className="detail-label">更新时间</span><span>{formatAdminTime(detail.updatedAt)}</span></div>
              <div><span className="detail-label">首次发布时间</span><span>{formatAdminTime(detail.firstPublishedAt)}</span></div>
              <div className="detail-wide"><span className="detail-label">成色说明</span><span>{detail.conditionNote || '—'}</span></div>
            </div>
          </Card>

          <Card className="page-card">
            <h2 className="section-heading">卖家摘要</h2>
            <div className="detail-grid">
              <div><span className="detail-label">卖家 ID</span><span className="mono-small">{detail.seller.id}</span></div>
              <div><span className="detail-label">昵称</span><span>{detail.seller.nickname}</span></div>
              <div>
                <span className="detail-label">账号状态</span>
                <span>
                  <Tag color={detail.seller.status === 'ACTIVE' ? 'green' : 'red'}>
                    {userStatusLabel(detail.seller.status)}
                  </Tag>
                </span>
              </div>
              <div>
                <span className="detail-label">认证状态</span>
                <span>
                  <Tag color={detail.seller.campusVerificationStatus === 'VERIFIED' ? 'green' : 'default'}>
                    {verificationStatusLabel(detail.seller.campusVerificationStatus)}
                  </Tag>
                </span>
              </div>
            </div>
            <Space wrap style={{ marginTop: 12 }}>
              <Button size="small" onClick={() => navigate('/users', { id: detail.seller.id })}>
                查看卖家详情
              </Button>
            </Space>
          </Card>

          <Card className="page-card">
            <h2 className="section-heading">风险摘要</h2>
            <div className="detail-grid">
              <div>
                <span className="detail-label">生效处置</span>
                <span>
                  {detail.latestActiveCase ? (
                    <Space size={4} wrap>
                      <CaseTypeTag caseType={detail.latestActiveCase.caseType} />
                      <Text className="mono-small">{detail.latestActiveCase.id}</Text>
                    </Space>
                  ) : (
                    '无'
                  )}
                </span>
              </div>
              <div>
                <span className="detail-label">生效预约</span>
                <span>
                  {detail.activeReservation
                    ? `${reservationStatusLabel(detail.activeReservation.status)} · ${formatAdminTime(detail.activeReservation.slotStart)}`
                    : '无'}
                </span>
              </div>
              <div><span className="detail-label">未决举报数</span><span>{detail.openReportCount}</span></div>
            </div>
          </Card>

          <Card className="page-card">
            <h2 className="section-heading">实拍图（{detail.images.length} 张）</h2>
            {detail.images.length > 0 ? (
              <div className="listing-image-grid">
                {detail.images.map((url, index) => (
                  <a
                    key={`${url}-${index}`}
                    href={url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="listing-image-link"
                    aria-label={`查看实拍图 ${index + 1}`}
                  >
                    <img src={url} alt={`实拍图 ${index + 1}`} className="listing-image" loading="lazy" />
                  </a>
                ))}
              </div>
            ) : (
              <Text type="secondary">暂无实拍图（历史数据或平台书封）</Text>
            )}
          </Card>

          <Card className="page-card table-card">
            <h2 className="section-heading section-heading-padded">处置记录（仅显示最近 20 条）</h2>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detail.cases}
              locale={{ emptyText: <EmptyState description="该书目暂无处置记录" /> }}
              scroll={{ x: 1200 }}
              columns={caseColumns}
            />
          </Card>

          <Card className="page-card table-card">
            <h2 className="section-heading section-heading-padded">预约记录（仅显示最近 20 条）</h2>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detail.reservations}
              locale={{ emptyText: <EmptyState description="该书目暂无预约记录" /> }}
              scroll={{ x: 1300 }}
              columns={reservationColumns}
            />
          </Card>

          <Card className="page-card table-card">
            <h2 className="section-heading section-heading-padded">举报记录（仅显示最近 20 条）</h2>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detail.reports}
              locale={{ emptyText: <EmptyState description="该书目暂无举报记录" /> }}
              scroll={{ x: 900 }}
              columns={reportColumns}
            />
          </Card>
        </>
      ) : null}
    </Space>
  );
}

function ListingListView({ query }: { query: RouteQuery }) {
  const { handleSessionError } = useAuth();
  const q = query.q ?? '';
  const status = parseEnumParam<StatusFilter>(query, 'status', STATUS_VALUES, 'ALL');
  const category = parseEnumParam<CategoryFilter>(query, 'category', CATEGORY_VALUES, 'ALL');
  const sellerId = parseUuidParam(query, 'sellerId') ?? '';
  const from = parseDateParam(query, 'from') ?? '';
  const to = parseDateParam(query, 'to') ?? '';
  const pages = parsePageCount(query);

  const [qInput, setQInput] = useState(q);
  const [sellerInput, setSellerInput] = useState(sellerId);
  useEffect(() => setQInput(q), [q]);
  useEffect(() => setSellerInput(sellerId), [sellerId]);

  const filters: ListingFilters = {
    ...(q ? { q } : {}),
    ...(status !== 'ALL' ? { status } : {}),
    ...(category !== 'ALL' ? { category } : {}),
    ...(sellerId ? { sellerId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };

  const list = useCursorList<AdminListingItem, ListingFilters>({
    filterKey: `listings|${q}|${status}|${category}|${sellerId}|${from}|${to}`,
    filters,
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit, ...rest }) =>
      adminApi.listAdminListings({
        ...rest,
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '书目列表加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多书目失败，请重试',
  });

  const buildQuery = (overrides: Record<string, string | undefined> = {}) => ({
    q: q || undefined,
    status: status === 'ALL' ? undefined : status,
    category: category === 'ALL' ? undefined : category,
    sellerId: sellerId || undefined,
    from: from || undefined,
    to: to || undefined,
    pages: pages > 1 ? String(pages) : undefined,
    ...overrides,
  });

  const applyFilters = (next: {
    q?: string;
    status?: StatusFilter;
    category?: CategoryFilter;
    sellerId?: string;
    from?: string;
    to?: string;
  }) => {
    const nextStatus = next.status ?? status;
    const nextCategory = next.category ?? category;
    const nextQ = next.q ?? qInput;
    const nextSeller = next.sellerId ?? sellerInput;
    const nextFrom = next.from ?? from;
    const nextTo = next.to ?? to;
    const sellerTrimmed = nextSeller.trim().toLowerCase();
    navigate('/listings', {
      q: nextQ.trim() || undefined,
      status: nextStatus === 'ALL' ? undefined : nextStatus,
      category: nextCategory === 'ALL' ? undefined : nextCategory,
      sellerId: parseUuidParam({ sellerId: sellerTrimmed }, 'sellerId') ?? undefined,
      from: nextFrom || undefined,
      to: nextTo || undefined,
      pages: undefined,
    });
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      navigate('/listings', buildQuery({ pages: loaded > 1 ? String(loaded) : undefined }), {
        replace: true,
      });
    }
  };

  const resetFilters = () => {
    navigate('/listings', {});
  };

  const columns: TableColumnsType<AdminListingItem> = [
    {
      title: '书目',
      key: 'listing',
      width: 300,
      render: (_, row) => (
        <Space size={10}>
          {row.coverImageUrl ? (
            <img src={row.coverImageUrl} alt="" className="listing-thumb" loading="lazy" />
          ) : (
            <div className="listing-thumb listing-thumb-placeholder" aria-hidden="true">书</div>
          )}
          <Space direction="vertical" size={2}>
            <Text strong>{row.title}</Text>
            <Text className="mono-small">{row.id}</Text>
            <Text type="secondary">{row.coverSource === 'SELLER' ? `实拍图 ${row.imageCount} 张` : '平台书封'}</Text>
          </Space>
        </Space>
      ),
    },
    {
      title: '分类 / 成色',
      key: 'category',
      width: 130,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text>{listingCategoryLabel(row.category)}</Text>
          <Text type="secondary">{conditionLabel(row.conditionLevel)}</Text>
        </Space>
      ),
    },
    {
      title: '价格',
      key: 'price',
      width: 130,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{formatYuan(row.priceCents)}</Text>
          <Text type="secondary">原价 {formatYuan(row.originalPriceCents)}</Text>
        </Space>
      ),
    },
    {
      title: '状态',
      key: 'status',
      width: 130,
      render: (_, row) => (
        <Tag color={LISTING_STATUS_COLORS[row.status]}>{listingStatusLabel(row.status)}</Tag>
      ),
    },
    {
      title: '卖家',
      key: 'seller',
      width: 220,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.seller.nickname}</Text>
          <Text className="mono-small">{row.seller.id}</Text>
          <Space size={4} wrap>
            <Tag color={row.seller.status === 'ACTIVE' ? 'green' : 'red'}>
              {userStatusLabel(row.seller.status)}
            </Tag>
            <Tag color={row.seller.campusVerificationStatus === 'VERIFIED' ? 'green' : 'default'}>
              {verificationStatusLabel(row.seller.campusVerificationStatus)}
            </Tag>
          </Space>
        </Space>
      ),
    },
    {
      title: '风险摘要',
      key: 'risk',
      width: 220,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text>
            {row.latestActiveCase
              ? `生效处置：${row.latestActiveCase.caseType === 'PERMANENT_REMOVE' ? '永久移除' : '强制下架'}`
              : '无生效处置'}
          </Text>
          <Text type="secondary">
            {row.activeReservation
              ? `生效预约：${reservationStatusLabel(row.activeReservation.status)}`
              : '无生效预约'}
          </Text>
          <Text type={row.openReportCount > 0 ? 'danger' : 'secondary'}>
            未决举报：{row.openReportCount}
          </Text>
        </Space>
      ),
    },
    {
      title: '创建时间',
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
        <Button size="small" onClick={() => navigate('/listings', buildQuery({ id: row.id }))}>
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
            <h1 className="page-heading">书目管理</h1>
            <p className="page-description">
              只读检索书目（仅按书名）与查看详情；可按状态、分类、卖家 UUID 与创建日期筛选。处置与申诉仍前往举报与处置 / 申诉复核页执行。
            </p>
          </div>
          <Space wrap>
            <Input.Search
              aria-label="搜索书名"
              placeholder="按书名搜索"
              allowClear
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              onSearch={(value) => applyFilters({ q: value })}
              style={{ width: 220 }}
            />
            <Select<StatusFilter>
              aria-label="书目状态筛选"
              value={status}
              onChange={(value) => applyFilters({ status: value })}
              style={{ width: 150 }}
              options={[
                { value: 'ALL', label: '全部状态' },
                ...Object.entries(LISTING_STATUS_LABELS).map(([value, label]) => ({ value: value as AdminListingStatus, label })),
              ]}
            />
            <Select<CategoryFilter>
              aria-label="书目分类筛选"
              value={category}
              onChange={(value) => applyFilters({ category: value })}
              style={{ width: 130 }}
              options={[
                { value: 'ALL', label: '全部分类' },
                { value: 'TEXTBOOK', label: '教材' },
                { value: 'EXAM_PREP', label: '考试辅导' },
                { value: 'LITERATURE', label: '文学' },
                { value: 'REFERENCE', label: '工具参考' },
              ]}
            />
            <Input.Search
              aria-label="按卖家 UUID 筛选"
              placeholder="卖家 UUID（完整 36 位）"
              allowClear
              value={sellerInput}
              onChange={(event) => setSellerInput(event.target.value)}
              onSearch={(value) => applyFilters({ sellerId: value })}
              style={{ width: 300 }}
            />
            <Button onClick={list.refresh} loading={list.loading}>
              刷新列表
            </Button>
          </Space>
        </div>
        <Space wrap style={{ marginTop: 12 }} align="center">
          <label className="form-label filter-inline-label" htmlFor="listings-from">创建日期从</label>
          <input
            id="listings-from"
            type="date"
            className="native-input filter-date"
            value={from}
            onChange={(event) => applyFilters({ from: event.target.value })}
            aria-label="创建日期从"
          />
          <label className="form-label filter-inline-label" htmlFor="listings-to">至</label>
          <input
            id="listings-to"
            type="date"
            className="native-input filter-date"
            value={to}
            onChange={(event) => applyFilters({ to: event.target.value })}
            aria-label="创建日期至"
          />
          <Button onClick={resetFilters}>重置筛选</Button>
          {sellerInput.trim() && !parseUuidParam({ sellerId: sellerInput.trim().toLowerCase() }, 'sellerId') && (
            <Text type="danger">卖家 UUID 格式不正确，未应用该筛选</Text>
          )}
        </Space>
        <Paragraph className="overview-meta">
          <Text type="secondary">
            {list.total !== null ? `共 ${list.total} 本书目，` : ''}当前已加载 {list.items.length} 条；排序：创建时间倒序。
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
        <ErrorState title="书目列表加载失败" message={list.loadError} onRetry={list.refresh} />
      ) : (
        <Card className="page-card table-card">
          <Table<AdminListingItem>
            rowKey="id"
            columns={columns}
            dataSource={list.items}
            loading={list.loading}
            pagination={false}
            scroll={{ x: 1450 }}
            locale={{
              emptyText: list.loading ? (
                <LoadingState description="正在加载书目…" />
              ) : (
                <EmptyState description="当前筛选条件下暂无书目" />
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
      {list.loadingMore && <Alert type="info" showIcon message="正在加载下一页书目…" />}
    </Space>
  );
}

export function ListingsPage({ query }: { query: RouteQuery }) {
  const detailId = parseUuidParam(query, 'id');
  return detailId ? (
    <ListingDetailView query={query} id={detailId} />
  ) : (
    <ListingListView query={query} />
  );
}
