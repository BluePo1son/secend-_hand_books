import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  InputNumber,
  Modal,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  type TableColumnsType,
} from 'antd';
import { ApiError, adminApi } from '../services/api';
import type { LocationItem } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { validateLocationForm } from '../utils/validation';
import { createLatestRequestCoordinator } from '../utils/latest-request';

const { Text } = Typography;

export function LocationsPage() {
  const { handleSessionError } = useAuth();
  const requests = useRef(createLatestRequestCoordinator()).current;
  const [reloadKey, setReloadKey] = useState(0);
  const [items, setItems] = useState<LocationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [actingId, setActingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LocationItem | null>(null);
  const [name, setName] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [sortOrder, setSortOrder] = useState<number | null>(0);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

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
      .listLocations()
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
        setLoadError(formatAdminError(error, '预约地点加载失败，请稍后重试'));
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, handleSessionError, requests]);

  const openCreate = () => {
    const nextSort = Math.min(
      9999,
      items.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1,
    );
    setEditing(null);
    setName('');
    setEnabled(true);
    setSortOrder(nextSort);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (record: LocationItem) => {
    setEditing(record);
    setName(record.name);
    setEnabled(record.enabled);
    setSortOrder(record.sortOrder);
    setFormErrors({});
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving) {
      return;
    }
    setModalOpen(false);
    setEditing(null);
    setFormErrors({});
  };

  const handleSave = async () => {
    if (saving) {
      return;
    }
    const validation = validateLocationForm({ name, enabled, sortOrder });
    setFormErrors(validation.errors);
    if (!validation.input) {
      return;
    }
    requests.invalidate();
    setSaving(true);
    try {
      const saved = editing
        ? await adminApi.updateLocation(editing.id, validation.input)
        : await adminApi.createLocation(validation.input);
      setModalOpen(false);
      setEditing(null);
      setFeedback({
        type: 'success',
        text: `已${editing ? '更新' : '创建'}地点「${saved.name}」`,
      });
      refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      const message = formatAdminError(error, '保存预约地点失败，请稍后重试');
      if (error instanceof ApiError && error.code === 'LOCATION_NAME_TAKEN') {
        setFormErrors({ name: message });
      } else if (error instanceof ApiError && error.code === 'LOCATION_NOT_FOUND') {
        setModalOpen(false);
        setEditing(null);
        setFeedback({ type: 'error', text: message });
        refresh();
      } else {
        setFormErrors({ form: message });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (record: LocationItem) => {
    if (actingId) {
      return;
    }
    requests.invalidate();
    setActingId(record.id);
    setFeedback(null);
    try {
      const updated = await adminApi.updateLocation(record.id, { enabled: !record.enabled });
      requests.invalidate();
      setItems((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setFeedback({
        type: 'success',
        text: `已${updated.enabled ? '启用' : '停用'}地点「${updated.name}」${
          updated.enabled ? '' : '；停用后不会再下发给学生'
        }`,
      });
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setFeedback({
        type: 'error',
        text: formatAdminError(error, '地点状态更新失败，请稍后重试'),
      });
      if (error instanceof ApiError && error.code === 'LOCATION_NOT_FOUND') {
        refresh();
      }
    } finally {
      setActingId(null);
    }
  };

  const columns: TableColumnsType<LocationItem> = [
    {
      title: '展示顺序',
      dataIndex: 'sortOrder',
      width: 110,
      sorter: (a, b) => a.sortOrder - b.sortOrder,
    },
    {
      title: '地点名称',
      dataIndex: 'name',
      width: 260,
      render: (value: string) => <Text strong>{value}</Text>,
    },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 120,
      render: (value: boolean) => (
        <Tag color={value ? 'green' : 'default'}>{value ? '启用中' : '已停用'}</Tag>
      ),
    },
    {
      title: '说明',
      key: 'hint',
      render: (_, record) =>
        record.enabled ? (
          '启用项会出现在学生端可预约地点配置中（M4 预约入口后续开放）'
        ) : (
          <Text type="secondary">停用项不会下发给学生</Text>
        ),
    },
    {
      title: '操作',
      key: 'actions',
      fixed: 'right',
      width: 196,
      render: (_, record) => (
        <Space>
          <Button size="small" onClick={() => openEdit(record)} disabled={Boolean(actingId)}>
            编辑
          </Button>
          <Button
            size="small"
            danger={record.enabled}
            loading={actingId === record.id}
            disabled={Boolean(actingId && actingId !== record.id)}
            onClick={() => void handleToggle(record)}
          >
            {record.enabled ? '停用' : '启用'}
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">预约地点</h1>
            <p className="page-description">
              维护校内公共交易地点的名称、启用状态与展示顺序。M2 只提供新建与更新接口，不提供删除；可停用不再使用的地点。
            </p>
          </div>
          <Space wrap>
            <Button type="primary" onClick={openCreate}>
              新建地点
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
          message="预约地点加载失败"
          description={loadError}
          action={
            <Button size="small" onClick={refresh}>
              重新加载
            </Button>
          }
        />
      )}

      <Card className="page-card table-card">
        <Table<LocationItem>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={loading}
          pagination={false}
          scroll={{ x: 760 }}
          locale={{ emptyText: loadError ? '加载失败，请重试' : '还没有预约地点，点击右上角新建' }}
        />
      </Card>

      <Modal
        open={modalOpen}
        title={editing ? '编辑预约地点' : '新建预约地点'}
        okText={editing ? '保存修改' : '创建地点'}
        cancelText="取消"
        confirmLoading={saving}
        okButtonProps={{ disabled: saving }}
        cancelButtonProps={{ disabled: saving }}
        onOk={() => void handleSave()}
        onCancel={closeModal}
        destroyOnHidden
      >
        <p className="modal-description">请只配置校内公共地点，不要填写私人详细地址。</p>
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
          <label className="form-label" htmlFor="location-name">
            地点名称（1–60 字）
          </label>
          <Input
            id="location-name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setFormErrors((current) => ({ ...current, name: '' }));
            }}
            maxLength={60}
            showCount
            placeholder="例如：图书馆门口"
            status={formErrors.name ? 'error' : undefined}
            disabled={saving}
          />
          {formErrors.name && <div className="field-error">{formErrors.name}</div>}

          <label className="form-label" htmlFor="location-sort">
            展示顺序（0–9999 的整数，越小越靠前）
          </label>
          <InputNumber
            id="location-sort"
            min={0}
            max={9999}
            precision={0}
            value={sortOrder}
            onChange={(value: number | null) => {
              setSortOrder(value);
              setFormErrors((current) => ({ ...current, sortOrder: '' }));
            }}
            style={{ width: '100%' }}
            disabled={saving}
          />
          {formErrors.sortOrder && <div className="field-error">{formErrors.sortOrder}</div>}

          <Space size="middle" className="switch-row">
            <Switch
              id="location-enabled"
              checked={enabled}
              onChange={(checked) => setEnabled(checked)}
              disabled={saving}
            />
            <label htmlFor="location-enabled">{enabled ? '启用，下发给学生' : '停用，不下发给学生'}</label>
          </Space>
          {formErrors.enabled && <div className="field-error">{formErrors.enabled}</div>}
        </div>
      </Modal>
    </Space>
  );
}
