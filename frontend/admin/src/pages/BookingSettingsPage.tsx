import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Input, InputNumber, Space, Typography } from 'antd';
import { ApiError, adminApi } from '../services/api';
import type { BookingSettings } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { validateBookingSettings } from '../utils/validation';
import { createLatestRequestCoordinator } from '../utils/latest-request';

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

function toForm(settings: BookingSettings): FormState {
  return {
    bookingDays: settings.bookingDays,
    slotMinutes: settings.slotMinutes,
    dayStart: settings.dayStart,
    dayEnd: settings.dayEnd,
    pendingTtlHours: settings.pendingTtlHours,
  };
}

export function BookingSettingsPage() {
  const { handleSessionError } = useAuth();
  const requests = useRef(createLatestRequestCoordinator()).current;
  const [reloadKey, setReloadKey] = useState(0);
  const [form, setForm] = useState<FormState>({ ...EMPTY_FORM });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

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
      .getBookingSettings()
      .then((settings) => {
        if (!cancelled && requests.isCurrent(requestToken)) {
          setForm(toForm(settings));
          setErrors({});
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
        setLoading(false);
        setLoadError(formatAdminError(error, '预约设置加载失败，请稍后重试'));
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, handleSessionError, requests]);

  const updateField = <K extends keyof FormState>(field: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: '', form: '', window: '' }));
    setFeedback(null);
  };

  const handleSave = async () => {
    if (saving) {
      return;
    }
    const validation = validateBookingSettings(form);
    setErrors(validation.errors);
    setFeedback(null);
    if (!validation.input) {
      return;
    }
    requests.invalidate();
    setSaving(true);
    try {
      const saved = await adminApi.updateBookingSettings(validation.input);
      requests.invalidate();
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

  const handleReload = () => {
    setFeedback(null);
    setErrors({});
    refresh();
  };

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div>
            <h1 className="page-heading">预约设置</h1>
            <p className="page-description">
              配置预约天数、单时段分钟数、每日可预约时间窗口与待确认时限。当前只保存参数；M4 的预约创建与可选时段页面仍为静态占位。
            </p>
          </div>
          <Button onClick={handleReload} loading={loading}>
            重新读取
          </Button>
        </div>
      </Card>

      {loadError && (
        <Alert
          type="error"
          showIcon
          message="预约设置加载失败"
          description={loadError}
          action={
            <Button size="small" onClick={refresh}>
              重试
            </Button>
          }
        />
      )}

      {loading ? (
        <Card className="page-card" loading />
      ) : (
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

          {!loadError || form.bookingDays !== null ? (
            <>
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
                  约束：结束时间必须晚于开始时间，且时间窗口长度至少容纳一个时段（例如 08:00–08:30 可容纳 30 分钟）。M2 修改配置不会自动生成具体可约时段。
                </Text>
              </div>

              <Space wrap>
                <Button type="primary" onClick={() => void handleSave()} loading={saving} disabled={saving}>
                  {saving ? '保存中…' : '保存预约设置'}
                </Button>
                <Button onClick={handleReload} disabled={saving}>
                  放弃修改并重新读取
                </Button>
              </Space>
            </>
          ) : (
            <Text type="secondary">暂时没有可编辑的配置，请先重试加载。</Text>
          )}
        </Card>
      )}
    </Space>
  );
}
