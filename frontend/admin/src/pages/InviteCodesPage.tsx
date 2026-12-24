import { useState } from 'react';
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
import { EmptyState, ErrorState, LoadingState } from '../components/AsyncState';
import { useLatestResource } from '../hooks/useLatestResource';

const { Text } = Typography;

export function InviteCodesPage() {
  const { admin, handleSessionError } = useAuth();
  const isSuperAdmin = admin?.role === 'SUPER_ADMIN';
  const resource = useLatestResource<{ items: InviteCodeItem[] }>({
    resourceKey: 'invite-codes',
    enabled: isSuperAdmin,
    load: () => adminApi.listInviteCodes(),
    onSessionError: handleSessionError,
    fallbackMessage: '邀请码列表加载失败，请稍后重试',
  });
  const items = resource.data?.items ?? [];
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
    resource.invalidate();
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
      resource.refresh();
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
      resource.refresh();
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

  const performToggle = async (record: InviteCodeItem) => {
    if (actingId) {
      return;
    }
    resource.invalidate();
    setActingId(record.id);
    setFeedback(null);
    try {
      const updated = await adminApi.setInviteCodeEnabled(record.id, !record.enabled);
      resource.invalidate();
      resource.updateData((current) =>
        current ? { items: current.items.map((item) => (item.id === updated.id ? updated : item)) } : current,
      );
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
      resource.refresh();
    } finally {
      setActingId(null);
    }
  };

  const confirmToggle = (record: InviteCodeItem) => {
    if (actingId) {
      return;
    }
    const enabling = !record.enabled;
    Modal.confirm({
      title: enabling ? '确认重新启用该邀请码？' : '确认停用该邀请码？',
      content: enabling
        ? `启用批次「${record.batchLabel}」后，该邀请码在有效期内可继续用于学生认证兑换。确认启用？`
        : `停用批次「${record.batchLabel}」后，新的学生将无法再使用该邀请码兑换认证；已经完成的兑换不受影响。确认停用？`,
      okText: enabling ? '确认启用' : '确认停用',
      cancelText: '取消',
      okButtonProps: enabling ? undefined : { danger: true },
      onOk: () => performToggle(record),
    });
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
          onClick={() => confirmToggle(record)}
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
            <Button onClick={resource.refresh} loading={resource.loading}>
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
      {resource.error && (
        <ErrorState title="邀请码列表加载失败" message={resource.error} onRetry={resource.refresh} />
      )}

      <Card className="page-card table-card">
        <Table<InviteCodeItem>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={resource.loading}
          pagination={false}
          scroll={{ x: 960 }}
          locale={{
            emptyText: resource.loading ? (
              <LoadingState description="正在加载邀请码列表…" />
            ) : resource.error ? null : (
              <EmptyState description="还没有邀请码批次，点击右上角创建" />
            ),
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
