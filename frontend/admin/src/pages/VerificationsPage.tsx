import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  Modal,
  Popconfirm,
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
import type { VerificationItem, VerificationStatus } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import {
  formatAdminTime,
  verificationMethodLabel,
  verificationStatusLabel,
} from '../utils/format';
import { parseEnumParam, parsePageCount } from '../utils/query';
import { validateRejectReason } from '../utils/validation';

const { Text, Paragraph } = Typography;

type FilterStatus = VerificationStatus | 'ALL';
const FILTER_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED', 'UNVERIFIED', 'ALL'] as const;

const STATUS_COLORS: Record<VerificationStatus, string> = {
  UNVERIFIED: 'default',
  PENDING: 'gold',
  VERIFIED: 'green',
  REJECTED: 'red',
};

export function VerificationsPage({ query }: { query: RouteQuery }) {
  const { handleSessionError } = useAuth();
  const status = parseEnumParam<FilterStatus>(query, 'status', FILTER_STATUSES, 'PENDING');
  const pages = parsePageCount(query);
  const list = useCursorList<VerificationItem, Record<string, never>>({
    filterKey: `verifications:${status}`,
    filters: {},
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit }) =>
      adminApi.listVerifications(status === 'ALL' ? undefined : status, {
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '认证审核列表加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多认证申请失败，请重试',
  });
  const items = list.items;
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<VerificationItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  const changeStatus = (value: FilterStatus) => {
    setFeedback(null);
    navigate('/verifications', { status: value });
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      navigate(
        '/verifications',
        { status, pages: loaded > 1 ? String(loaded) : undefined },
        { replace: true },
      );
    }
  };

  const handleApprove = async (record: VerificationItem) => {
    if (actingId) {
      return;
    }
    list.invalidate();
    setActingId(record.id);
    setFeedback(null);
    try {
      await adminApi.approveVerification(record.id);
      setFeedback({ type: 'success', text: `已通过 ${record.user.nickname} 的认证申请` });
      list.refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setFeedback({ type: 'error', text: formatAdminError(error, '审核通过失败，请稍后重试') });
      list.refresh();
    } finally {
      setActingId(null);
    }
  };

  const openReject = (record: VerificationItem) => {
    setRejectTarget(record);
    setRejectReason('');
    setRejectError('');
  };

  const closeReject = () => {
    if (actingId) {
      return;
    }
    setRejectTarget(null);
    setRejectReason('');
    setRejectError('');
  };

  const handleReject = async () => {
    if (!rejectTarget || actingId) {
      return;
    }
    const validation = validateRejectReason(rejectReason);
    if (!validation.ok) {
      setRejectError(validation.message);
      return;
    }
    list.invalidate();
    setActingId(rejectTarget.id);
    setRejectError('');
    try {
      await adminApi.rejectVerification(rejectTarget.id, validation.reason);
      const nickname = rejectTarget.user.nickname;
      setRejectTarget(null);
      setRejectReason('');
      setFeedback({ type: 'success', text: `已驳回 ${nickname} 的认证申请` });
      list.refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setRejectError(formatAdminError(error, '驳回失败，请稍后重试'));
      list.refresh();
    } finally {
      setActingId(null);
    }
  };

  const columns: TableColumnsType<VerificationItem> = [
    {
      title: '申请人',
      key: 'user',
      width: 180,
      render: (_, record) => (
        <Space direction="vertical" size={2}>
          <Text strong>{record.user.nickname}</Text>
          <Space size={4} wrap>
            {record.user.status === 'BANNED' && <Tag color="red">账号已封禁</Tag>}
            <Text type="secondary" className="mono-small">
              {record.userId}
            </Text>
          </Space>
        </Space>
      ),
    },
    {
      title: '方式',
      dataIndex: 'method',
      width: 96,
      render: (method: VerificationItem['method']) => verificationMethodLabel(method),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 96,
      render: (value: VerificationStatus) => (
        <Tag color={STATUS_COLORS[value]}>{verificationStatusLabel(value)}</Tag>
      ),
    },
    {
      title: '申请说明',
      dataIndex: 'statement',
      width: 280,
      render: (value: string | null) =>
        value ? (
          <Paragraph className="table-paragraph" ellipsis={{ rows: 4, expandable: true }}>
            {value}
          </Paragraph>
        ) : (
          <Text type="secondary">—（无文字说明）</Text>
        ),
    },
    {
      title: '驳回原因',
      dataIndex: 'decisionReason',
      width: 200,
      render: (value: string | null) => value || <Text type="secondary">—</Text>,
    },
    {
      title: '提交时间（北京时间）',
      dataIndex: 'submittedAt',
      width: 166,
      render: (value: string | null) => formatAdminTime(value),
    },
    {
      title: '审核时间（北京时间）',
      dataIndex: 'reviewedAt',
      width: 166,
      render: (value: string | null) => formatAdminTime(value),
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 176,
      render: (_, record) => {
        if (record.status !== 'PENDING') {
          return <Text type="secondary">已处理，仅查看</Text>;
        }
        return (
          <Space>
            <Popconfirm
              title="确认通过该认证申请？"
              description="通过后该学生可立即使用全部学生端功能。"
              okText="确认通过"
              cancelText="取消"
              onConfirm={() => handleApprove(record)}
            >
              <Button type="primary" size="small" loading={actingId === record.id}>
                通过
              </Button>
            </Popconfirm>
            <Button danger size="small" disabled={actingId === record.id} onClick={() => openReject(record)}>
              驳回
            </Button>
          </Space>
        );
      },
    },
  ];

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">认证审核</h1>
            <p className="page-description">
              查看学生提交的校内认证说明并通过或驳回。默认显示待审核申请。
            </p>
          </div>
          <Space wrap>
            <Select
              aria-label="认证状态筛选"
              value={status}
              onChange={changeStatus}
              options={[
                { value: 'PENDING', label: '待审核' },
                { value: 'VERIFIED', label: '已通过' },
                { value: 'REJECTED', label: '已驳回' },
                { value: 'UNVERIFIED', label: '未认证' },
                { value: 'ALL', label: '全部' },
              ]}
              style={{ width: 128 }}
            />
            <Button onClick={list.refresh} loading={list.loading}>
              刷新列表
            </Button>
          </Space>
        </div>
        <Paragraph className="overview-meta">
          <Text type="secondary">
            {list.total !== null ? `共 ${list.total} 条认证记录，` : ''}当前已加载 {items.length} 条；
            排序：提交时间正序（最早提交在前）。
          </Text>
        </Paragraph>
      </Card>

      {feedback && (
        <Alert
          type={feedback.type}
          showIcon
          message={feedback.text}
          closable
          onClose={() => setFeedback(null)}
        />
      )}
      {list.loadMoreError && (
        <ErrorState
          title="加载更多失败"
          message={list.loadMoreError}
          onRetry={() => void loadMore()}
          retryText="重试加载更多"
        />
      )}
      {list.loadError && !list.loading && (
        <ErrorState title="认证列表加载失败" message={list.loadError} onRetry={list.refresh} />
      )}

      <Card className="page-card table-card">
        <Table<VerificationItem>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={list.loading}
          pagination={false}
          scroll={{ x: 1280 }}
          locale={{
            emptyText: list.loading ? (
              <LoadingState description="正在加载认证申请…" />
            ) : list.loadError ? null : (
              <EmptyState
                description={
                  status === 'PENDING'
                    ? '当前没有待审核的认证申请'
                    : '当前筛选条件下没有认证记录'
                }
              />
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
      {list.loadingMore && <Alert type="info" showIcon message="正在加载下一页认证申请…" />}

      <Modal
        open={Boolean(rejectTarget)}
        title="驳回认证申请"
        okText="确认驳回"
        cancelText="取消"
        okButtonProps={{ danger: true }}
        confirmLoading={Boolean(rejectTarget && actingId === rejectTarget.id)}
        onOk={() => void handleReject()}
        onCancel={closeReject}
        destroyOnHidden
      >
        <p className="modal-description">
          将驳回 <strong>{rejectTarget?.user.nickname}</strong> 的申请。原因会展示给申请人，填写后仍可重新认证。
        </p>
        {rejectError && (
          <Alert
            className="page-alert"
            type="error"
            showIcon
            message={rejectError}
            closable
            onClose={() => setRejectError('')}
          />
        )}
        <label className="form-label" htmlFor="reject-reason">
          驳回原因（1–300 字，必填）
        </label>
        <Input.TextArea
          id="reject-reason"
          value={rejectReason}
          onChange={(event) => {
            setRejectReason(event.target.value);
            if (rejectError) {
              setRejectError('');
            }
          }}
          maxLength={300}
          showCount
          rows={4}
          placeholder="请具体说明需要补充或更正的内容"
          disabled={Boolean(rejectTarget && actingId === rejectTarget.id)}
        />
      </Modal>
    </Space>
  );
}
