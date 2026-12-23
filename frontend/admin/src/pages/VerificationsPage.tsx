import { useCallback, useEffect, useRef, useState } from 'react';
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
import { adminApi } from '../services/api';
import type { VerificationItem, VerificationStatus } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import {
  formatAdminTime,
  verificationMethodLabel,
  verificationStatusLabel,
} from '../utils/format';
import { validateRejectReason } from '../utils/validation';
import { createLatestRequestCoordinator } from '../utils/latest-request';

const { Text, Paragraph } = Typography;

type FilterStatus = VerificationStatus | 'ALL';

const STATUS_COLORS: Record<VerificationStatus, string> = {
  UNVERIFIED: 'default',
  PENDING: 'gold',
  VERIFIED: 'green',
  REJECTED: 'red',
};

export function VerificationsPage() {
  const { handleSessionError } = useAuth();
  const requests = useRef(createLatestRequestCoordinator()).current;
  const [status, setStatus] = useState<FilterStatus>('PENDING');
  const [reloadKey, setReloadKey] = useState(0);
  const [items, setItems] = useState<VerificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [actingId, setActingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<VerificationItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  const refresh = useCallback(() => {
    requests.invalidate();
    setReloadKey((value) => value + 1);
  }, [requests]);

  useEffect(() => {
    let cancelled = false;
    const requestToken = requests.begin();
    setLoading(true);
    setLoadError('');
    adminApi
      .listVerifications(status === 'ALL' ? undefined : status)
      .then((result) => {
        if (!cancelled && requests.isCurrent(requestToken)) {
          setItems(result.items);
          setLoading(false);
        }
      })
      .catch((error: unknown) => {
        if (cancelled || !requests.isCurrent(requestToken)) {
          return;
        }
        if (handleSessionError(error)) {
          return;
        }
        setItems([]);
        setLoading(false);
        setLoadError(formatAdminError(error, '认证审核列表加载失败，请稍后重试'));
      });
    return () => {
      cancelled = true;
    };
  }, [status, reloadKey, handleSessionError, requests]);

  const handleApprove = async (record: VerificationItem) => {
    if (actingId) {
      return;
    }
    requests.invalidate();
    setActingId(record.id);
    setFeedback(null);
    try {
      await adminApi.approveVerification(record.id);
      setFeedback({ type: 'success', text: `已通过 ${record.user.nickname} 的认证申请` });
      refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setFeedback({ type: 'error', text: formatAdminError(error, '审核通过失败，请稍后重试') });
      refresh();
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
    requests.invalidate();
    setActingId(rejectTarget.id);
    setRejectError('');
    try {
      await adminApi.rejectVerification(rejectTarget.id, validation.reason);
      const nickname = rejectTarget.user.nickname;
      setRejectTarget(null);
      setRejectReason('');
      setFeedback({ type: 'success', text: `已驳回 ${nickname} 的认证申请` });
      refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setRejectError(formatAdminError(error, '驳回失败，请稍后重试'));
      refresh();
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
              查看学生提交的校内认证说明并通过或驳回。默认显示待审核；列表最多返回 200 条，不分页。
            </p>
          </div>
          <Space wrap>
            <Select
              aria-label="认证状态筛选"
              value={status}
              onChange={(value: FilterStatus) => {
                requests.invalidate();
                setStatus(value);
                setFeedback(null);
              }}
              options={[
                { value: 'PENDING', label: '待审核' },
                { value: 'VERIFIED', label: '已通过' },
                { value: 'REJECTED', label: '已驳回' },
                { value: 'UNVERIFIED', label: '未认证' },
                { value: 'ALL', label: '全部' },
              ]}
              style={{ width: 128 }}
            />
            <Button onClick={refresh} loading={loading}>
              刷新列表
            </Button>
          </Space>
        </div>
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
      {loadError && (
        <Alert
          type="error"
          showIcon
          message="认证列表加载失败"
          description={loadError}
          action={
            <Button size="small" onClick={refresh}>
              重新加载
            </Button>
          }
        />
      )}

      <Card className="page-card table-card">
        <Table<VerificationItem>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={loading}
          pagination={false}
          scroll={{ x: 1280 }}
          locale={{
            emptyText: loadError
              ? '加载失败，请查看上方错误并重试'
              : status === 'PENDING'
                ? '当前没有待审核的认证申请'
                : '当前筛选条件下没有认证记录',
          }}
        />
      </Card>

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
