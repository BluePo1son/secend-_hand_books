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
  AdminReservationDetail,
  AdminReservationItem,
  AdminReservationParty,
  AdminReservationStatus,
} from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminTime } from '../utils/format';
import {
  CANCEL_ACTOR_LABELS,
  LISTING_STATUS_COLORS,
  RESERVATION_STATUS_COLORS,
  RESERVATION_STATUS_LABELS,
  formatYuan,
  listingStatusLabel,
  reservationStatusLabel,
  userStatusLabel,
} from '../utils/admin-query';
import { parseEnumParam, parsePageCount, parseUuidParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const STATUS_VALUES = [
  'ALL',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
] as const;
type StatusFilter = (typeof STATUS_VALUES)[number];

type ReservationFilters = {
  status?: AdminReservationStatus;
  listingId?: string;
  buyerId?: string;
  sellerId?: string;
  from?: string;
  to?: string;
  slotDate?: string;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDateParam(query: RouteQuery, key: string): string | undefined {
  const value = query[key]?.trim();
  return value && DATE_PATTERN.test(value) ? value : undefined;
}

function reservationQuery(query: RouteQuery) {
  const pages = parsePageCount(query);
  return {
    status: query.status || undefined,
    listingId: query.listingId || undefined,
    buyerId: query.buyerId || undefined,
    sellerId: query.sellerId || undefined,
    from: query.from || undefined,
    to: query.to || undefined,
    slotDate: query.slotDate || undefined,
    ...(pages > 1 ? { pages: String(pages) } : {}),
  };
}

function PartySummary({
  title,
  party,
  showStudentId,
}: {
  title: string;
  party: AdminReservationParty & { studentIdMasked?: string | null };
  showStudentId?: boolean;
}) {
  return (
    <Card className="page-card">
      <h2 className="section-heading">{title}</h2>
      <div className="detail-grid">
        <div><span className="detail-label">用户 ID</span><span className="mono-small">{party.id}</span></div>
        <div><span className="detail-label">昵称</span><span>{party.nickname}</span></div>
        <div>
          <span className="detail-label">账号状态</span>
          <span>
            <Tag color={party.status === 'ACTIVE' ? 'green' : 'red'}>{userStatusLabel(party.status)}</Tag>
          </span>
        </div>
        {showStudentId && (
          <div><span className="detail-label">脱敏学号</span><span>{party.studentIdMasked ?? '—'}</span></div>
        )}
      </div>
      <Space wrap style={{ marginTop: 12 }}>
        <Button size="small" onClick={() => navigate('/users', { id: party.id })}>
          查看用户详情
        </Button>
      </Space>
    </Card>
  );
}

function ReservationDetailView({ query, id }: { query: RouteQuery; id: string }) {
  const { handleSessionError } = useAuth();
  const resource = useLatestResource<AdminReservationDetail>({
    resourceKey: `reservation:${id}`,
    load: () => adminApi.getAdminReservation(id),
    onSessionError: handleSessionError,
    fallbackMessage: '预约详情加载失败，请稍后重试',
  });
  const detail = resource.data;

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">预约详情</h1>
            <p className="page-description">
              只读查看预约状态、面交时段与地点快照、买卖双方摘要及取消/拒绝原因；不提供修改或取消入口。
            </p>
          </div>
          <Space wrap>
            <Button onClick={() => navigate('/reservations', reservationQuery(query))}>返回预约列表</Button>
            {detail && (
              <Button onClick={() => navigate('/listings', { id: detail.listing.id })}>
                查看书目详情
              </Button>
            )}
          </Space>
        </div>
      </Card>

      {resource.error && !resource.loading ? (
        <ErrorState title="预约详情加载失败" message={resource.error} onRetry={resource.refresh} />
      ) : resource.loading && !detail ? (
        <Card className="page-card">
          <LoadingState description="正在加载预约详情…" />
        </Card>
      ) : detail ? (
        <>
          <Card className="page-card">
            <h2 className="section-heading">基本信息</h2>
            <div className="detail-grid">
              <div><span className="detail-label">预约 ID</span><span className="mono-small">{detail.id}</span></div>
              <div>
                <span className="detail-label">状态</span>
                <span>
                  <Tag color={RESERVATION_STATUS_COLORS[detail.status]}>
                    {reservationStatusLabel(detail.status)}
                  </Tag>
                </span>
              </div>
              <div>
                <span className="detail-label">面交时段</span>
                <span>{formatAdminTime(detail.slotStart)} – {formatAdminTime(detail.slotEnd)}</span>
              </div>
              <div><span className="detail-label">地点快照</span><span>{detail.locationNameSnapshot}</span></div>
              <div><span className="detail-label">地点 ID</span><span className="mono-small">{detail.locationId}</span></div>
              <div><span className="detail-label">确认截止时间</span><span>{formatAdminTime(detail.confirmationDeadline)}</span></div>
              <div><span className="detail-label">卖家响应时间</span><span>{formatAdminTime(detail.respondedAt)}</span></div>
              <div><span className="detail-label">完成时间</span><span>{formatAdminTime(detail.completedAt)}</span></div>
              <div><span className="detail-label">取消时间</span><span>{formatAdminTime(detail.cancelledAt)}</span></div>
              <div>
                <span className="detail-label">取消方</span>
                <span>{detail.cancelledBy ? CANCEL_ACTOR_LABELS[detail.cancelledBy] ?? detail.cancelledBy : '—'}</span>
              </div>
              <div><span className="detail-label">创建时间</span><span>{formatAdminTime(detail.createdAt)}</span></div>
              <div><span className="detail-label">更新时间</span><span>{formatAdminTime(detail.updatedAt)}</span></div>
              <div className="detail-wide"><span className="detail-label">买家备注</span><span>{detail.note || '—'}</span></div>
              <div className="detail-wide"><span className="detail-label">取消原因</span><span>{detail.cancelReason || '—'}</span></div>
              <div className="detail-wide"><span className="detail-label">卖家拒绝原因</span><span>{detail.rejectReason || '—'}</span></div>
            </div>
          </Card>

          <Card className="page-card">
            <h2 className="section-heading">关联书目</h2>
            <div className="detail-grid">
              <div><span className="detail-label">书目 ID</span><span className="mono-small">{detail.listing.id}</span></div>
              <div><span className="detail-label">书名</span><span>{detail.listing.title}</span></div>
              <div>
                <span className="detail-label">书目状态</span>
                <span>
                  <Tag color={LISTING_STATUS_COLORS[detail.listing.status]}>
                    {listingStatusLabel(detail.listing.status)}
                  </Tag>
                </span>
              </div>
              <div><span className="detail-label">售价</span><span>{formatYuan(detail.listing.priceCents)}</span></div>
              <div><span className="detail-label">封面来源</span><span>{detail.listing.coverSource === 'SELLER' ? '卖家实拍' : '平台书封'}</span></div>
            </div>
          </Card>

          <PartySummary title="买家" party={detail.buyer} showStudentId />
          <PartySummary title="卖家" party={detail.seller} showStudentId />
        </>
      ) : null}
    </Space>
  );
}

function ReservationListView({ query }: { query: RouteQuery }) {
  const { handleSessionError } = useAuth();
  const status = parseEnumParam<StatusFilter>(query, 'status', STATUS_VALUES, 'ALL');
  const listingId = parseUuidParam(query, 'listingId') ?? '';
  const buyerId = parseUuidParam(query, 'buyerId') ?? '';
  const sellerId = parseUuidParam(query, 'sellerId') ?? '';
  const from = parseDateParam(query, 'from') ?? '';
  const to = parseDateParam(query, 'to') ?? '';
  const slotDate = parseDateParam(query, 'slotDate') ?? '';
  const pages = parsePageCount(query);

  const [listingInput, setListingInput] = useState(listingId);
  const [buyerInput, setBuyerInput] = useState(buyerId);
  const [sellerInput, setSellerInput] = useState(sellerId);
  useEffect(() => setListingInput(listingId), [listingId]);
  useEffect(() => setBuyerInput(buyerId), [buyerId]);
  useEffect(() => setSellerInput(sellerId), [sellerId]);

  const filters: ReservationFilters = {
    ...(status !== 'ALL' ? { status } : {}),
    ...(listingId ? { listingId } : {}),
    ...(buyerId ? { buyerId } : {}),
    ...(sellerId ? { sellerId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(slotDate ? { slotDate } : {}),
  };

  const list = useCursorList<AdminReservationItem, ReservationFilters>({
    filterKey: `reservations|${status}|${listingId}|${buyerId}|${sellerId}|${from}|${to}|${slotDate}`,
    filters,
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit, ...rest }) =>
      adminApi.listAdminReservations({
        ...rest,
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '预约列表加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多预约失败，请重试',
  });

  const buildQuery = (overrides: Record<string, string | undefined> = {}) => ({
    status: status === 'ALL' ? undefined : status,
    listingId: listingId || undefined,
    buyerId: buyerId || undefined,
    sellerId: sellerId || undefined,
    from: from || undefined,
    to: to || undefined,
    slotDate: slotDate || undefined,
    pages: pages > 1 ? String(pages) : undefined,
    ...overrides,
  });

  const applyFilters = (next: {
    status?: StatusFilter;
    listingId?: string;
    buyerId?: string;
    sellerId?: string;
    from?: string;
    to?: string;
    slotDate?: string;
  }) => {
    const nextStatus = next.status ?? status;
    const nextFrom = next.from ?? from;
    const nextTo = next.to ?? to;
    const nextSlotDate = next.slotDate ?? slotDate;
    const nextListing = next.listingId ?? listingInput;
    const nextBuyer = next.buyerId ?? buyerInput;
    const nextSeller = next.sellerId ?? sellerInput;
    navigate('/reservations', {
      status: nextStatus === 'ALL' ? undefined : nextStatus,
      listingId: parseUuidParam({ listingId: nextListing.trim().toLowerCase() }, 'listingId') ?? undefined,
      buyerId: parseUuidParam({ buyerId: nextBuyer.trim().toLowerCase() }, 'buyerId') ?? undefined,
      sellerId: parseUuidParam({ sellerId: nextSeller.trim().toLowerCase() }, 'sellerId') ?? undefined,
      from: nextFrom || undefined,
      to: nextTo || undefined,
      slotDate: nextSlotDate || undefined,
      pages: undefined,
    });
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      navigate('/reservations', buildQuery({ pages: loaded > 1 ? String(loaded) : undefined }), {
        replace: true,
      });
    }
  };

  const columns: TableColumnsType<AdminReservationItem> = [
    {
      title: '预约',
      key: 'reservation',
      width: 250,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Tag color={RESERVATION_STATUS_COLORS[row.status]}>{reservationStatusLabel(row.status)}</Tag>
          <Text className="mono-small">{row.id}</Text>
          <Text type="secondary">创建于 {formatAdminTime(row.createdAt)}</Text>
        </Space>
      ),
    },
    {
      title: '面交时段 / 地点',
      key: 'slot',
      width: 230,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text>{formatAdminTime(row.slotStart)} – {formatAdminTime(row.slotEnd)}</Text>
          <Text type="secondary">{row.locationNameSnapshot}</Text>
        </Space>
      ),
    },
    {
      title: '书目',
      key: 'listing',
      width: 240,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.listing.title}</Text>
          <Text className="mono-small">{row.listing.id}</Text>
          <Space size={4} wrap>
            <Tag color={LISTING_STATUS_COLORS[row.listing.status]}>
              {listingStatusLabel(row.listing.status)}
            </Tag>
            <Text type="secondary">{formatYuan(row.listing.priceCents)}</Text>
          </Space>
        </Space>
      ),
    },
    {
      title: '买家',
      key: 'buyer',
      width: 190,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.buyer.nickname}</Text>
          <Text className="mono-small">{row.buyer.id}</Text>
          <Tag color={row.buyer.status === 'ACTIVE' ? 'green' : 'red'}>{userStatusLabel(row.buyer.status)}</Tag>
        </Space>
      ),
    },
    {
      title: '卖家',
      key: 'seller',
      width: 190,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.seller.nickname}</Text>
          <Text className="mono-small">{row.seller.id}</Text>
          <Tag color={row.seller.status === 'ACTIVE' ? 'green' : 'red'}>{userStatusLabel(row.seller.status)}</Tag>
        </Space>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 100,
      render: (_, row) => (
        <Button size="small" onClick={() => navigate('/reservations', buildQuery({ id: row.id }))}>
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
            <h1 className="page-heading">预约查询</h1>
            <p className="page-description">
              只读查询预约记录，可按状态、书目/买家/卖家 UUID、创建日期与面交日期（上海自然日）筛选；不提供修改或取消入口。
            </p>
          </div>
          <Space wrap>
            <Select<StatusFilter>
              aria-label="预约状态筛选"
              value={status}
              onChange={(value) => applyFilters({ status: value })}
              style={{ width: 150 }}
              options={[
                { value: 'ALL', label: '全部状态' },
                ...Object.entries(RESERVATION_STATUS_LABELS).map(([value, label]) => ({
                  value: value as AdminReservationStatus,
                  label,
                })),
              ]}
            />
            <Input.Search
              aria-label="按书目 UUID 筛选"
              placeholder="书目 UUID"
              allowClear
              value={listingInput}
              onChange={(event) => setListingInput(event.target.value)}
              onSearch={(value) => applyFilters({ listingId: value })}
              style={{ width: 290 }}
            />
            <Input.Search
              aria-label="按买家 UUID 筛选"
              placeholder="买家 UUID"
              allowClear
              value={buyerInput}
              onChange={(event) => setBuyerInput(event.target.value)}
              onSearch={(value) => applyFilters({ buyerId: value })}
              style={{ width: 290 }}
            />
            <Input.Search
              aria-label="按卖家 UUID 筛选"
              placeholder="卖家 UUID"
              allowClear
              value={sellerInput}
              onChange={(event) => setSellerInput(event.target.value)}
              onSearch={(value) => applyFilters({ sellerId: value })}
              style={{ width: 290 }}
            />
            <Button onClick={list.refresh} loading={list.loading}>
              刷新列表
            </Button>
          </Space>
        </div>
        <Space wrap style={{ marginTop: 12 }} align="center">
          <label className="form-label filter-inline-label" htmlFor="reservations-from">创建日期从</label>
          <input
            id="reservations-from"
            type="date"
            className="native-input filter-date"
            value={from}
            onChange={(event) => applyFilters({ from: event.target.value })}
            aria-label="创建日期从"
          />
          <label className="form-label filter-inline-label" htmlFor="reservations-to">至</label>
          <input
            id="reservations-to"
            type="date"
            className="native-input filter-date"
            value={to}
            onChange={(event) => applyFilters({ to: event.target.value })}
            aria-label="创建日期至"
          />
          <label className="form-label filter-inline-label" htmlFor="reservations-slot-date">面交日期</label>
          <input
            id="reservations-slot-date"
            type="date"
            className="native-input filter-date"
            value={slotDate}
            onChange={(event) => applyFilters({ slotDate: event.target.value })}
            aria-label="面交日期"
          />
          <Button onClick={() => navigate('/reservations', {})}>重置筛选</Button>
        </Space>
        <Paragraph className="overview-meta">
          <Text type="secondary">
            {list.total !== null ? `共 ${list.total} 条预约，` : ''}当前已加载 {list.items.length} 条；排序：创建时间倒序。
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
        <ErrorState title="预约列表加载失败" message={list.loadError} onRetry={list.refresh} />
      ) : (
        <Card className="page-card table-card">
          <Table<AdminReservationItem>
            rowKey="id"
            columns={columns}
            dataSource={list.items}
            loading={list.loading}
            pagination={false}
            scroll={{ x: 1250 }}
            locale={{
              emptyText: list.loading ? (
                <LoadingState description="正在加载预约…" />
              ) : (
                <EmptyState description="当前筛选条件下暂无预约" />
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
      {list.loadingMore && <Alert type="info" showIcon message="正在加载下一页预约…" />}
    </Space>
  );
}

export function ReservationsPage({ query }: { query: RouteQuery }) {
  const detailId = parseUuidParam(query, 'id');
  return detailId ? (
    <ReservationDetailView query={query} id={detailId} />
  ) : (
    <ReservationListView query={query} />
  );
}
