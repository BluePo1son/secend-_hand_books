import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Card, Input, InputNumber, Modal, Space, Typography } from 'antd';
import { EmptyState, ErrorState } from '../components/AsyncState';
import { useLatestResource } from '../hooks/useLatestResource';
import { ApiError, adminApi } from '../services/api';
import type { BookingSettings } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { validateBookingSettings } from '../utils/validation';

const { Text } = Typography;

interface FormState {
  bookingDays: number | null;
  slotMinutes: number | null;
  dayStart: string;
  dayEnd: string;
  pendingTtlHours: number | null;
}

const EMPTY_FORM: FormState = {
  bookingDays: null,
  slotMinutes: null,
  dayStart: '',
  dayEnd: '',
  pendingTtlHours: null,
};

const FIELD_LABELS: Record<keyof BookingSettings, string> = {
  bookingDays: '可预约未来天数',
  slotMinutes: '单个时段分钟数',
  dayStart: '每日开始时间',
  dayEnd: '每日结束时间',
  pendingTtlHours: '待确认有效小时数',
};

function toForm(settings: BookingSettings): FormState {
  return {
    bookingDays: settings.bookingDays,
    slotMinutes: settings.slotMinutes,
    dayStart: settings.dayStart,
    dayEnd: settings.dayEnd,
    pendingTtlHours: settings.pendingTtlHours,
  };
}

function changedSettings(current: BookingSettings, next: BookingSettings): (keyof BookingSettings)[] {
  return (Object.keys(FIELD_LABELS) as (keyof BookingSettings)[]).filter(
    (key) => current[key] !== next[key],
  );
}

export function BookingSettingsPage() {
  const { handleSessionError } = useAuth();
  const resource = useLatestResource<BookingSettings>({
    resourceKey: 'booking-settings',
    load: () => adminApi.getBookingSettings(),
    onSessionError: handleSessionError,
    fallbackMessage: '预约设置加载失败，请稍后重试',
  });
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    if (resource.data) {
      setForm(toForm(resource.data));
      setErrors({});
    }
  }, [resource.data]);

  const updateField = <K extends keyof FormState>(field: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '', window: '' }));
    setFeedback(null);
  };

  const saveSettings = async (input: BookingSettings) => {
    if (saving) {
      return;
    }
    resource.invalidate();
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await adminApi.updateBookingSettings(input);
      resource.invalidate();
      resource.updateData(() => saved);
      setForm(toForm(saved));
      setErrors({});
      setFeedback({ type: 'success', text: '预约设置已保存，重新读取将以服务端最新配置为准。' });
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      const message = formatAdminError(error, '预约设置保存失败，请稍后重试');
      if (
        error instanceof ApiError &&
        (error.code === 'INVALID_BOOKING_SETTINGS' || error.code === 'VALIDATION_ERROR')
      ) {
        setErrors({ form: message });
      } else {
        setFeedback({ type: 'error', text: message });
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmSave = () => {
    if (saving) {
      return;
    }
    if (!resource.data) {
      setErrors({});
      setFeedback({ type: 'error', text: '当前没有已加载的配置，请重新读取后再保存。' });
      return;
    }
    const validation = validateBookingSettings(form);
    setErrors(validation.errors);
    setFeedback(null);
    if (!validation.input) {
      return;
    }
    const changed = changedSettings(resource.data, validation.input);
    if (changed.length === 0) {
      setFeedback({ type: 'info', text: '配置没有变化，无需保存。' });
      return;
    }
    const diff: ReactNode = (
      <div>
        <p>以下修改将影响保存后的新预约：</p>
        <ul>
          {changed.map((key) => (
            <li key={key}>
              {FIELD_LABELS[key]}：{String(resource.data![key])} → {String(validation.input![key])}
            </li>
          ))}
        </ul>
        <p>已存在的预约保留提交时的时段快照，不会被改写。</p>
      </div>
    );
    Modal.confirm({
      title: '确认保存预约设置？',
      content: diff,
      okText: '确认保存',
      cancelText: '再检查',
      onOk: () => saveSettings(validation.input!),
    });
  };

  const handleReload = () => {
    if (saving) {
      return;
    }
    setFeedback(null);
    setErrors({});
    resource.refresh();
  };

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">预约设置</h1>
            <p className="page-description">
              配置预约天数、单时段分钟数、每日可预约时间窗口与待确认时限。保存后仅影响后续新预约，已提交的预约保留原时段快照。
            </p>
          </div>
          <Button onClick={handleReload} loading={resource.loading} disabled={saving}>
            重新读取
          </Button>
        </div>
      </Card>

      {resource.error && (
        <ErrorState
          title="预约设置加载失败"
          message={resource.error}
          onRetry={resource.refresh}
          retryText="重试"
        />
      )}

      {resource.loading ? (
        <Card className="page-card" loading />
      ) : resource.data && form.bookingDays !== null ? (
        <Card className="page-card" title="当前生效配置">
          {feedback && (
            <Alert
              className="page-alert"
              type={feedback.type}
              showIcon
              message={feedback.text}
              closable
              onClose={() => setFeedback(null)}
            />
          )}
          {errors.form && (
            <Alert
              className="page-alert"
              type="error"
              showIcon
              message={errors.form}
              closable
              onClose={() => setErrors((current) => ({ ...current, form: '' }))}
            />
          )}
          {errors.window && (
            <Alert
              className="page-alert"
              type="error"
              showIcon
              message={errors.window}
            />
          )}

          <div className="settings-grid">
            <div className="form-field">
              <label className="form-label" htmlFor="booking-days">
                可预约未来天数（1–30）
              </label>
              <InputNumber
                id="booking-days"
                min={1}
                max={30}
                precision={0}
                value={form.bookingDays}
                onChange={(value: number | null) => updateField('bookingDays', value)}
                status={errors.bookingDays ? 'error' : undefined}
                style={{ width: '100%' }}
                disabled={saving}
              />
              {errors.bookingDays && <div className="field-error">{errors.bookingDays}</div>}
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="slot-minutes">
                单个时段分钟数（5–240）
              </label>
              <InputNumber
                id="slot-minutes"
                min={5}
                max={240}
                precision={0}
                value={form.slotMinutes}
                onChange={(value: number | null) => updateField('slotMinutes', value)}
                status={errors.slotMinutes ? 'error' : undefined}
                style={{ width: '100%' }}
                disabled={saving}
              />
              {errors.slotMinutes && <div className="field-error">{errors.slotMinutes}</div>}
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="day-start">
                每日开始时间（HH:mm，24 小时制）
              </label>
              <Input
                id="day-start"
                value={form.dayStart}
                onChange={(event) => updateField('dayStart', event.target.value)}
                maxLength={5}
                placeholder="08:00"
                status={errors.dayStart ? 'error' : undefined}
                disabled={saving}
              />
              {errors.dayStart && <div className="field-error">{errors.dayStart}</div>}
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="day-end">
                每日结束时间（HH:mm，24 小时制）
              </label>
              <Input
                id="day-end"
                value={form.dayEnd}
                onChange={(event) => updateField('dayEnd', event.target.value)}
                maxLength={5}
                placeholder="22:00"
                status={errors.dayEnd ? 'error' : undefined}
                disabled={saving}
              />
              {errors.dayEnd && <div className="field-error">{errors.dayEnd}</div>}
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="pending-ttl">
                待确认申请有效小时数（1–168）
              </label>
              <InputNumber
                id="pending-ttl"
                min={1}
                max={168}
                precision={0}
                value={form.pendingTtlHours}
                onChange={(value: number | null) => updateField('pendingTtlHours', value)}
                status={errors.pendingTtlHours ? 'error' : undefined}
                style={{ width: '100%' }}
                disabled={saving}
              />
              {errors.pendingTtlHours && (
                <div className="field-error">{errors.pendingTtlHours}</div>
              )}
            </div>
          </div>

          <div className="settings-hint">
            <Text type="secondary">
              约束：结束时间必须晚于开始时间，且时间窗口长度至少容纳一个时段（例如 08:00–08:30 可容纳 30 分钟）。修改并保存后会影响后续可预约时段，不会改写已存在的预约结束时间。
            </Text>
          </div>

          <Space wrap>
            <Button type="primary" onClick={confirmSave} loading={saving} disabled={saving}>
              {saving ? '保存中…' : '保存预约设置'}
            </Button>
            <Button onClick={handleReload} disabled={saving}>
              放弃修改并重新读取
            </Button>
          </Space>
        </Card>
      ) : !resource.error ? (
        <Card className="page-card">
          <EmptyState description="暂时没有可编辑的配置，请重新读取。" />
        </Card>
      ) : null}
    </Space>
  );
}
