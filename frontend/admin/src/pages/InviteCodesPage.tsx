import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  InputNumber,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { ApiError, adminApi } from '../services/api';
import type { CreatedInviteCode, InviteCodeItem } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { formatAdminTime } from '../utils/format';
import { validateInviteCodeForm } from '../utils/validation';
import { createLatestRequestCoordinator } from '../utils/latest-request';

const { Text } = Typography;

export function InviteCodesPage() {
  const { admin, handleSessionError } = useAuth();
  const requests = useRef(createLatestRequestCoordinator()).current;
  const isSuperAdmin = admin?.role === 'SUPER_ADMIN';
  const [reloadKey, setReloadKey] = useState(0);
  const [items, setItems] = useState<InviteCodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [actingId, setActingId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [batchLabel, setBatchLabel] = useState('');
  const [expiresLocal, setExpiresLocal] = useState('');
  const [maxUses, setMaxUses] = useState<number | null>(30);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [createdCode, setCreatedCode] = useState<CreatedInviteCode | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const refresh = useCallback(() => {
    requests.invalidate();
    setReloadKey((value) => value + 1);
  }, [requests]);

  useEffect(() => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const requestToken = requests.begin();
    setLoading(true);
    setLoadError('');
    adminApi
      .listInviteCodes()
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
        setLoadError(formatAdminError(error, '邀请码列表加载失败，请稍后重试'));
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, isSuperAdmin, handleSessionError, requests]);

  if (!isSuperAdmin) {
    return (
      <Card className="page-card">
        <div className="forbidden-card">
          <div className="forbidden-code">403</div>
          <h1 className="page-heading">无权限访问邀请码管理</h1>
          <p className="page-description">邀请码的创建、列表查看与启停仅超级管理员可见和操作。当前页面不会请求邀请码接口。</p>
        </div>
      </Card>
    );
  }

  const openCreate = () => {
    setBatchLabel('');
    setExpiresLocal('');
    setMaxUses(30);
    setFormErrors({});
    setCreateOpen(true);
  };

  const closeCreate = () => {
    if (creating) {
      return;
    }
    setCreateOpen(false);
    setFormErrors({});
  };

  const handleCreate = async () => {
    if (creating) {
      return;
    }
    const validation = validateInviteCodeForm({ batchLabel, expiresLocal, maxUses });
    setFormErrors(validation.errors);
    if (!validation.input) {
      return;
    }
    requests.invalidate();
    setCreating(true);
    try {
      const result = await adminApi.createInviteCode(validation.input);
      setCreatedCode(result);
      setCopyState('idle');
      setCreateOpen(false);
      setBatchLabel('');
      setExpiresLocal('');
      setMaxUses(30);
      setFormErrors({});
      setFeedback({
        type: 'success',
        text: `已创建邀请码批次「${result.batchLabel}」，请立即在弹窗中复制保存明文。`,
      });
      refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      const message = formatAdminError(error, '创建邀请码失败，请稍后重试');
      if (error instanceof ApiError && error.code === 'INVITE_EXPIRY_IN_PAST') {
        setFormErrors({ expiresAt: message });
      } else {
        setFormErrors({ form: message });
      }
    } finally {
      setCreating(false);
    }
  };

  const closeCreated = () => {
    setCreatedCode(null);
    setCopyState('idle');
  };

  const copyCreatedCode = async () => {
    if (!createdCode) {
      return;
    }
    try {
      await navigator.clipboard.writeText(createdCode.code);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };

  const handleToggle = async (record: InviteCodeItem) => {
    if (actingId) {
      return;
    }
    requests.invalidate();
    setActingId(record.id);
    setFeedback(null);
    try {
      const updated = await adminApi.setInviteCodeEnabled(record.id, !record.enabled);
      requests.invalidate();
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setFeedback({
        type: 'success',
        text: `已${updated.enabled ? '启用' : '停用'}批次「${updated.batchLabel}」`,
      });
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setFeedback({
        type: 'error',
        text: formatAdminError(error, '邀请码状态更新失败，请稍后重试'),
      });
      if (error instanceof ApiError && error.code === 'INVITE_CODE_NOT_FOUND') {
        refresh();
      }
    } finally {
      setActingId(null);
    }
  };

  const columns: TableColumnsType<InviteCodeItem> = [
    {
      title: '批次',
      dataIndex: 'batchLabel',
      width: 220,
      render: (value: string, record) => (
        <Space direction="vertical" size={2}>
          <Text strong>{value}</Text>
          <Text type="secondary" className="mono-small">
            {record.id}
          </Text>
        </Space>
      ),
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 92,
      render: (enabled: boolean) => (
        <Tag color={enabled ? 'green' : 'default'}>{enabled ? '启用中' : '已停用'}</Tag>
      ),
    },
    {
      title: '已使用 / 上限',
      key: 'usage',
      width: 130,
      render: (_, record) => `${record.usedCount} / ${record.maxUses}`,
    },
    {
      title: '过期时间（北京时间）',
      dataIndex: 'expiresAt',
      width: 184,
      render: (value: string) => formatAdminTime(value),
    },
    {
      title: '创建时间（北京时间）',
      dataIndex: 'createdAt',
      width: 184,
      render: (value: string) => formatAdminTime(value),
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 132,
      render: (_, record) => (
        <Button
          danger={record.enabled}
          size="small"
          loading={actingId === record.id}
          disabled={Boolean(actingId && actingId !== record.id)}
          onClick={() => void handleToggle(record)}
        >
          {record.enabled ? '停用' : '重新启用'}
        </Button>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">邀请码管理</h1>
            <p className="page-description">
              仅超级管理员可查看和操作。明文邀请码只在创建成功响应中出现一次，列表不会再次返回，前端也不会存储或打印明文。
            </p>
          </div>
          <Space wrap>
            <Button type="primary" onClick={openCreate}>
              创建邀请码
            </Button>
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
          message="邀请码列表加载失败"
          description={loadError}
          action={
            <Button size="small" onClick={refresh}>
              重新加载
            </Button>
          }
        />
      )}

      <Card className="page-card table-card">
        <Table<InviteCodeItem>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={loading}
          pagination={false}
          scroll={{ x: 960 }}
          locale={{
            emptyText: loadError ? '加载失败，请重试' : '还没有邀请码批次，点击右上角创建',
          }}
        />
      </Card>

      <Modal
        open={createOpen}
        title="创建邀请码批次"
        okText="创建邀请码"
        cancelText="取消"
        confirmLoading={creating}
        okButtonProps={{ disabled: creating }}
        cancelButtonProps={{ disabled: creating }}
        onOk={() => void handleCreate()}
        onCancel={closeCreate}
        destroyOnHidden
      >
        <p className="modal-description">
          过期时间按北京时间填写，提交时转换为 ISO UTC；使用次数上限由后端校验。创建成功后的明文只展示一次。
        </p>
        {formErrors.form && (
          <Alert
            className="page-alert"
            type="error"
            showIcon
            message={formErrors.form}
            closable
            onClose={() => setFormErrors((current) => ({ ...current, form: '' }))}
          />
        )}
        <div className="modal-form">
          <label className="form-label" htmlFor="invite-batch-label">
            批次名称（1–80 字）
          </label>
          <Input
            id="invite-batch-label"
            value={batchLabel}
            onChange={(event) => {
              setBatchLabel(event.target.value);
              setFormErrors((current) => ({ ...current, batchLabel: '' }));
            }}
            maxLength={80}
            showCount
            placeholder="例如：2027 春季试运行第一批"
            status={formErrors.batchLabel ? 'error' : undefined}
            disabled={creating}
          />
          {formErrors.batchLabel && <div className="field-error">{formErrors.batchLabel}</div>}

          <label className="form-label" htmlFor="invite-expiry">
            过期时间（北京时间）
          </label>
          <input
            id="invite-expiry"
            className={`native-input ${formErrors.expiresAt ? 'native-input-error' : ''}`}
            type="datetime-local"
            value={expiresLocal}
            onChange={(event) => {
              setExpiresLocal(event.target.value);
              setFormErrors((current) => ({ ...current, expiresAt: '' }));
            }}
            disabled={creating}
          />
          {formErrors.expiresAt && <div className="field-error">{formErrors.expiresAt}</div>}

          <label className="form-label" htmlFor="invite-max-uses">
            可使用次数上限（1–1000）
          </label>
          <InputNumber
            id="invite-max-uses"
            min={1}
            max={1000}
            precision={0}
            value={maxUses}
            onChange={(value: number | null) => {
              setMaxUses(value);
              setFormErrors((current) => ({ ...current, maxUses: '' }));
            }}
            style={{ width: '100%' }}
            disabled={creating}
          />
          {formErrors.maxUses && <div className="field-error">{formErrors.maxUses}</div>}
        </div>
      </Modal>

      <Modal
        open={createdCode !== null}
        title="邀请码已创建 · 请立即复制保存"
        maskClosable={false}
        onCancel={closeCreated}
        footer={[
          <Button key="copy" type="primary" onClick={() => void copyCreatedCode()}>
            复制明文邀请码
          </Button>,
          <Button key="close" onClick={closeCreated}>
            我已保存，关闭
          </Button>,
        ]}
      >
        {createdCode && (
          <Space direction="vertical" size="middle" className="one-time-code-panel">
            <Alert
              type="warning"
              showIcon
              message="明文只显示这一次"
              description="关闭弹窗后无法再次查看；列表、停用接口和页面刷新都不会返回明文。请立即通过安全渠道交给运营人员，不要写入日志或截图外传。"
            />
            <div>
              <div className="form-label">批次：{createdCode.batchLabel}</div>
              <Input
                readOnly
                value={createdCode.code}
                className="one-time-code"
                aria-label="一次性邀请码明文"
                onFocus={(event) => event.currentTarget.select()}
              />
            </div>
            {copyState === 'copied' && (
              <Alert type="success" showIcon message="已复制到剪贴板，请妥善保管。" />
            )}
            {copyState === 'failed' && (
              <Alert
                type="info"
                showIcon
                message="自动复制不可用，请手动选中上方明文并复制。"
              />
            )}
            <Text type="secondary">
              过期时间：{formatAdminTime(createdCode.expiresAt)}（北京时间） · 可使用 {createdCode.usedCount} / {createdCode.maxUses}
            </Text>
          </Space>
        )}
      </Modal>
    </Space>
  );
}
