import { useState } from 'react';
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
import { EmptyState, ErrorState, LoadingState } from '../components/AsyncState';
import { useCursorList } from '../hooks/useCursorList';
import { navigate, type RouteQuery } from '../router';
import { parsePageCount } from '../utils/query';

const { Paragraph, Text } = Typography;

export function LocationsPage({ query = {} }: { query?: RouteQuery } = {}) {
  const { handleSessionError } = useAuth();
  const pages = parsePageCount(query);
  const list = useCursorList<LocationItem, Record<string, never>>({
    filterKey: 'locations',
    filters: {},
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit }) =>
      adminApi.listLocations({
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '预约地点加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多预约地点失败，请重试',
  });
  const [patched, setPatched] = useState<Record<string, LocationItem>>({});
  const items = list.items.map((item) => patched[item.id] ?? item);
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

  const refreshList = () => {
    setPatched({});
    list.refresh();
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      navigate(
        '/locations',
        { pages: loaded > 1 ? String(loaded) : undefined },
        { replace: true },
      );
    }
  };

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
    list.invalidate();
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
      refreshList();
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
        list.refresh();
      } else {
        setFormErrors({ form: message });
      }
    } finally {
      setSaving(false);
    }
  };

  const performToggle = async (record: LocationItem) => {
    if (actingId) {
      return;
    }
    list.invalidate();
    setActingId(record.id);
    setFeedback(null);
    try {
      const updated = await adminApi.updateLocation(record.id, { enabled: !record.enabled });
      list.invalidate();
      setPatched((current) => ({ ...current, [updated.id]: updated }));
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
      list.refresh();
    } finally {
      setActingId(null);
    }
  };

  const confirmToggle = (record: LocationItem) => {
    if (actingId) {
      return;
    }
    const enabling = !record.enabled;
    Modal.confirm({
      title: enabling ? '确认启用该预约地点？' : '确认停用该预约地点？',
      content: enabling
        ? `启用地点「${record.name}」后，该地点会恢复下发给学生用于新预约。确认启用？`
        : `停用地点「${record.name}」后，该地点不再下发给学生，也不能用于新预约；已有预约记录保留原地点快照。确认停用？`,
      okText: enabling ? '确认启用' : '确认停用',
      cancelText: '取消',
      okButtonProps: enabling ? undefined : { danger: true },
      onOk: () => performToggle(record),
    });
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
          '启用项会出现在学生端可预约地点中'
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
            onClick={() => confirmToggle(record)}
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
              维护校内公共交易地点的名称、启用状态与展示顺序。可停用不再使用的地点；当前不提供删除。
            </p>
          </div>
          <Space wrap>
            <Button type="primary" onClick={openCreate}>
              新建地点
            </Button>
            <Button onClick={refreshList} loading={list.loading}>
              刷新列表
            </Button>
          </Space>
        </div>
        <Paragraph className="overview-meta">
          <Text type="secondary">
            {list.total !== null ? `共 ${list.total} 个预约地点，` : ''}当前已加载 {items.length} 条；
            排序：展示顺序升序。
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
        <ErrorState title="预约地点加载失败" message={list.loadError} onRetry={list.refresh} />
      )}

      <Card className="page-card table-card">
        <Table<LocationItem>
          rowKey="id"
          columns={columns}
          dataSource={items}
          loading={list.loading}
          pagination={false}
          scroll={{ x: 760 }}
          locale={{
            emptyText: list.loading ? (
              <LoadingState description="正在加载预约地点…" />
            ) : list.loadError ? null : (
              <EmptyState description="还没有预约地点，点击右上角新建" />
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
      {list.loadingMore && <Alert type="info" showIcon message="正在加载下一页预约地点…" />}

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
