import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Input, Modal, Select, Space, Table, Tag, Typography, type TableColumnsType } from 'antd';
import { adminApi } from '../services/api';
import type { AdminReportItem, GovReasonCode, GovReportStatus, GovScanStatus } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { formatAdminTime } from '../utils/format';
import {
  GOV_REASON_OPTIONS, canBanUsers, canPermanentlyRemove, govReasonLabel, govReportStatusLabel, govScanStatusLabel,
  govTargetLabel, newIdempotencyKey, reportTargetSummary, setGovernanceUserTarget, validateEnforcementFields,
  validateResolutionNote,
} from '../utils/governance';
import { createLatestRequestCoordinator } from '../utils/latest-request';
import { navigate } from '../router';

const { Paragraph, Text } = Typography;
const { TextArea } = Input;
type EnforcementAction = 'NONE' | 'force-delist' | 'permanently-remove';

export function ReportsPage() {
  const { admin, handleSessionError } = useAuth();
  const role = admin!.role;
  const requests = useRef(createLatestRequestCoordinator()).current;
  const enforcementKeyRef = useRef('');
  const enforcementDoneRef = useRef(false);
  const [statusFilter, setStatusFilter] = useState<GovReportStatus | 'ALL'>('OPEN');
  const [scanFilter, setScanFilter] = useState<GovScanStatus | 'ALL'>('ALL');
  const [items, setItems] = useState<AdminReportItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<AdminReportItem | null>(null);
  const [resolutionStatus, setResolutionStatus] = useState<'RESOLVED' | 'DISMISSED'>('RESOLVED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [action, setAction] = useState<EnforcementAction>('NONE');
  const [reasonCode, setReasonCode] = useState<GovReasonCode>('FALSE_INFO');
  const [reasonDetail, setReasonDetail] = useState('');
  const [ruleBasis, setRuleBasis] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(() => {
    requests.invalidate();
    setReloadKey((value) => value + 1);
  }, [requests]);

  useEffect(() => {
    let cancelled = false;
    const token = requests.begin();
    setLoading(true);
    setLoadError('');
    setLoadingMore(false);
    setItems([]);
    setNextCursor(null);
    adminApi.listReports({
      ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
      ...(scanFilter === 'ALL' ? {} : { scanStatus: scanFilter }),
      limit: 20,
    }).then((page) => {
      if (cancelled || !requests.isCurrent(token)) return;
      setItems(page.items); setNextCursor(page.nextCursor); setLoading(false);
    }).catch((error: unknown) => {
      if (cancelled || !requests.isCurrent(token)) return;
      if (handleSessionError(error)) return;
      setItems([]); setNextCursor(null); setLoading(false);
      setLoadError(formatAdminError(error, '举报队列加载失败，请稍后重试'));
    });
    return () => { cancelled = true; };
  }, [statusFilter, scanFilter, reloadKey, handleSessionError, requests]);

  const loadMore = async () => {
    if (!nextCursor || loadingMore || loading) return;
    const token = requests.begin();
    setLoadingMore(true);
    try {
      const page = await adminApi.listReports({
        ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
        ...(scanFilter === 'ALL' ? {} : { scanStatus: scanFilter }),
        cursor: nextCursor, limit: 20,
      });
      if (!requests.isCurrent(token)) return;
      const seen = new Set(items.map((item) => item.id));
      setItems([...items, ...page.items.filter((item) => !seen.has(item.id))]);
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (!requests.isCurrent(token)) return;
      if (handleSessionError(error)) return;
      setFeedback({ type: 'error', text: formatAdminError(error, '加载更多举报失败，请重试') });
    } finally { if (requests.isCurrent(token)) setLoadingMore(false); }
  };

  const resetEnforcementKey = () => { enforcementKeyRef.current = ''; enforcementDoneRef.current = false; };

  const openReport = (record: AdminReportItem) => {
    setSelected(record);
    setResolutionStatus('RESOLVED');
    setResolutionNote(record.resolutionNote ?? '');
    setAction('NONE');
    setReasonCode(record.reasonCode);
    setReasonDetail('');
    setRuleBasis('');
    setEvidenceText('');
    setFormError('');
    enforcementKeyRef.current = '';
    enforcementDoneRef.current = false;
  };

  const closeModal = () => { if (!submitting) setSelected(null); };

  const submitResolution = async () => {
    if (!selected || !admin || submitting) return;
    const note = validateResolutionNote(resolutionNote);
    if (!note.ok) { setFormError(note.message); return; }
    const listing = selected.target?.listing ?? null;
    const enforce = resolutionStatus === 'RESOLVED' && action !== 'NONE' && listing;
    let fields: ReturnType<typeof validateEnforcementFields> | null = null;
    if (enforce) {
      fields = validateEnforcementFields({ reasonCode, reasonDetail, ruleBasis, evidenceText });
      if (!fields.ok) { setFormError(Object.values(fields.errors)[0] ?? '处置字段不合法'); return; }
      if (action === 'permanently-remove' && !canPermanentlyRemove(role)) {
        setFormError('仅超级管理员可永久移除书目'); return;
      }
    }
    if (action === 'permanently-remove' && !enforce) {
      setFormError('永久移除需要有效的书目目标'); return;
    }
    requests.invalidate();
    setSubmitting(true); setFormError('');
    let enforcementDone = enforcementDoneRef.current;
    let enforcedMessage = '';
    try {
      if (enforce && listing && fields?.ok && !enforcementDone) {
        if (!enforcementKeyRef.current) enforcementKeyRef.current = newIdempotencyKey();
        const result = await adminApi.enforceListing(listing.id, action as 'force-delist' | 'permanently-remove', fields.value, enforcementKeyRef.current, selected.id);
        enforcementDone = true; enforcementDoneRef.current = true;
        enforcedMessage = `已执行${govTargetLabel('LISTING')}处置 ${result.caseType === 'PERMANENT_REMOVE' ? '永久移除' : '强制下架'}（处置单 ${result.id}）`;
      }
      await adminApi.resolveReport(selected.id, { status: resolutionStatus, resolutionNote: note.value });
      if (!admin) return;
      setSelected(null);
      setFeedback({ type: 'success', text: `${enforcedMessage ? `${enforcedMessage}；` : ''}举报已${resolutionStatus === 'RESOLVED' ? '处理并归档' : '判定不成立'}，队列已刷新。` });
      refresh();
    } catch (error) {
      if (handleSessionError(error)) return;
      const message = formatAdminError(error, '举报处理失败，请稍后重试');
      setFormError(enforcementDone ? `书目处置已成功，但举报归档失败：${message}` : message);
      setFeedback({ type: 'error', text: message });
      if (enforcementDone) setSelected(null);
      refresh();
    } finally { setSubmitting(false); }
  };

  const confirmAndSubmit = () => {
    if (submitting) return;
    if (resolutionStatus === 'DISMISSED' || action === 'NONE') {
      void submitResolution();
      return;
    }
    Modal.confirm({
      title: action === 'permanently-remove' ? '确认永久移除书目？' : '确认强制下架书目？',
      content: '将按当前填写的原因、依据与文本引用执行处置，并同步取消该书生效预约、会话转为只读；不会自动回售。确认继续？',
      okText: '确认执行',
      cancelText: '再检查',
      okButtonProps: { danger: true },
      onOk: () => submitResolution(),
    });
  };

  const goUserGovernance = (id: string, nickname?: string, status?: 'ACTIVE' | 'BANNED', source = '举报目标') => {
    if (!canBanUsers(role)) return;
    setGovernanceUserTarget({ id, nickname, status, source });
    setSelected(null);
    navigate('/enforcement');
  };

  const columns: TableColumnsType<AdminReportItem> = [
    {
      title: '状态 / 扫描', key: 'status', width: 170,
      render: (_, r) => <Space direction="vertical" size={2}><Tag color={r.status === 'OPEN' ? 'gold' : r.status === 'IN_REVIEW' ? 'blue' : 'default'}>{govReportStatusLabel(r.status)}</Tag><Tag color={r.scanStatus === 'FLAGGED' ? 'red' : 'default'}>{govScanStatusLabel(r.scanStatus)}</Tag>{r.needsPriorityReview && <Tag color="volcano">优先复核 FLAGGED</Tag>}</Space>,
    },
    {
      title: '目标公开摘要 / 举报内容', key: 'target',
      render: (_, r) => <Space direction="vertical" size={4}><Text strong>{govTargetLabel(r.targetType)}：{reportTargetSummary(r)}</Text><Text type="secondary">原因：{govReasonLabel(r.reasonCode)}</Text><Paragraph className="table-paragraph">{r.detail || '（无补充说明）'}</Paragraph><Text className="mono-small">举报 ID：{r.id} · 目标：{r.targetId}</Text></Space>,
    },
    { title: '举报人', key: 'reporter', width: 150, render: (_, r) => r.reporter ? <Space direction="vertical" size={2}><Text>{r.reporter.nickname}</Text><Text className="mono-small">{r.reporter.id}</Text></Space> : <Text type="secondary">公开账号不可用</Text> },
    { title: '提交 / 处理时间', key: 'time', width: 185, render: (_, r) => <Space direction="vertical" size={2}><Text>{formatAdminTime(r.createdAt)}</Text><Text type="secondary">处理：{formatAdminTime(r.handledAt)}</Text></Space> },
    { title: '操作', key: 'action', width: 130, render: (_, r) => <Button type={r.status === 'OPEN' || r.status === 'IN_REVIEW' ? 'primary' : 'default'} onClick={() => openReport(r)}>{r.status === 'OPEN' || r.status === 'IN_REVIEW' ? '查看并处理' : '查看详情'}</Button> },
  ];

  const target = selected?.target;
  const pending = selected ? selected.status === 'OPEN' || selected.status === 'IN_REVIEW' : false;

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div><h1 className="page-heading">举报与处置</h1><p className="page-description">真实举报队列与纯文本原文。FLAGGED 只表示建议运营优先复核，不自动处罚；不删除被举报消息，不将外部链接变为可点击。永久移除仅超级管理员；强制下架 OPERATOR 与 SUPER_ADMIN 均可。</p></div>
          <Space wrap>
            <Select aria-label="举报状态筛选" value={statusFilter} onChange={(value) => { requests.invalidate(); setStatusFilter(value); setFeedback(null); }} style={{ width: 142 }} options={[{ value: 'ALL', label: '全部状态' }, { value: 'OPEN', label: '待处理' }, { value: 'IN_REVIEW', label: '复核中' }, { value: 'RESOLVED', label: '已处理' }, { value: 'DISMISSED', label: '不成立' }]} />
            <Select aria-label="扫描标记筛选" value={scanFilter} onChange={(value) => { requests.invalidate(); setScanFilter(value); setFeedback(null); }} style={{ width: 154 }} options={[{ value: 'ALL', label: '全部扫描标记' }, { value: 'FLAGGED', label: 'FLAGGED 优先复核' }, { value: 'PENDING', label: '待扫描' }, { value: 'PASSED', label: '已通过' }]} />
            <Button onClick={refresh} loading={loading}>刷新队列</Button>
          </Space>
        </div>
      </Card>
      {feedback && <Alert className="page-alert" type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} />}
      {loadError && <Alert className="page-alert" type="error" showIcon message={loadError} />}
      <Card className="page-card table-card">
        <Table<AdminReportItem> rowKey="id" columns={columns} dataSource={items} loading={loading} pagination={false} locale={{ emptyText: loading ? '正在加载举报队列…' : loadError ? '加载失败，请重试' : '当前筛选条件下暂无举报' }} scroll={{ x: 1050 }} />
        {nextCursor && <div className="pagination-footer"><Button onClick={() => void loadMore()} loading={loadingMore} disabled={loadingMore || loading}>加载更多</Button></div>}
      </Card>
      <Modal open={selected !== null} title="举报详情与处置" width={760} onCancel={closeModal} footer={null} destroyOnHidden>
        {selected && (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Space wrap><Tag color={selected.needsPriorityReview ? 'red' : 'default'}>{selected.needsPriorityReview ? 'FLAGGED · 建议优先复核（非处罚结论）' : `扫描：${govScanStatusLabel(selected.scanStatus)}`}</Tag><Tag>{govReportStatusLabel(selected.status)}</Tag><Text className="mono-small">举报 ID：{selected.id}</Text></Space>
            <div className="detail-block"><Text strong>目标公开摘要（{govTargetLabel(selected.targetType)}）</Text><Paragraph className="table-paragraph">{reportTargetSummary(selected)}</Paragraph><Text className="mono-small">targetId：{selected.targetId}</Text></div>
            {target?.message && <div className="detail-block"><Text strong>被举报消息原文（仅授权运营可见，不删除）</Text><Paragraph className="table-paragraph">{target.message.body ?? '（非文本消息或正文为空）'}</Paragraph><Text className="mono-small">消息 #{target.message.id} · 会话 {target.message.conversationId} · 发送者 {target.message.actorUserId} · {formatAdminTime(target.message.createdAt)}</Text></div>}
            <div className="detail-block"><Text strong>举报原因与说明（纯文本）</Text><Paragraph className="table-paragraph">原因：{govReasonLabel(selected.reasonCode)}</Paragraph><Paragraph className="table-paragraph">{selected.detail || '（无补充说明）'}</Paragraph><Text type="secondary">举报人：{selected.reporter ? `${selected.reporter.nickname}（${selected.reporter.id}）` : '公开账号不可用'} · 提交 {formatAdminTime(selected.createdAt)}</Text></div>
            {selected.handledAt && <Alert type="info" showIcon message={`已处理：${govReportStatusLabel(selected.status)} · ${formatAdminTime(selected.handledAt)}`} description={<Paragraph className="table-paragraph">{selected.resolutionNote || '（无结论）'}</Paragraph>} />}
            {!pending && selected.resolutionNote && <div className="detail-block"><Text strong>处理结论</Text><Paragraph className="table-paragraph">{selected.resolutionNote}</Paragraph></div>}
            {canBanUsers(role) && target?.user && <Button onClick={() => goUserGovernance(target.user!.id, target.user!.nickname, target.user!.status, '举报目标用户')}>前往账号治理（{target.user.nickname}）</Button>}
            {canBanUsers(role) && target?.listing?.sellerId && <Button onClick={() => goUserGovernance(target.listing!.sellerId, undefined, undefined, '举报书目卖家')}>治理该卖家账号（Seller ID）</Button>}
            {pending && (
              <div className="detail-block">
                <Text strong>填写处理结论并执行</Text>
                <label className="form-label" htmlFor="report-resolution-status">举报结论</label>
                <Select id="report-resolution-status" value={resolutionStatus} onChange={(v) => { setResolutionStatus(v); if (v === 'DISMISSED') { setAction('NONE'); resetEnforcementKey(); } setFormError(''); }} style={{ width: '100%' }} disabled={submitting || enforcementDoneRef.current} options={[{ value: 'RESOLVED', label: '成立/已核实 → 已处理（RESOLVED）' }, { value: 'DISMISSED', label: '不成立 → 不成立（DISMISSED；不得处置书目）' }]} />
                <label className="form-label" htmlFor="report-resolution-note">处理结论说明（1–500 字，纯文本）</label>
                <TextArea id="report-resolution-note" rows={3} value={resolutionNote} maxLength={500} showCount onChange={(e) => { setResolutionNote(e.target.value); setFormError(''); }} disabled={submitting} placeholder="说明核实情况与结论；链接按纯文本保存显示" />
                {resolutionStatus === 'RESOLVED' && target?.listing && (
                  <>
                    <label className="form-label" htmlFor="report-enforcement-action">书目处置（可选；需先核实举报成立）</label>
                    <Select id="report-enforcement-action" value={action} onChange={(v) => { setAction(v); resetEnforcementKey(); setFormError(''); }} style={{ width: '100%' }} disabled={submitting || enforcementDoneRef.current} options={[{ value: 'NONE', label: '不执行书目处置（仅归档举报）' }, { value: 'force-delist', label: '强制下架书目（同步取消生效预约、会话只读；不回售）' }, ...(canPermanentlyRemove(role) ? [{ value: 'permanently-remove', label: '永久移除书目（仅 SUPER_ADMIN；同步取消生效预约、不回售）' }] : [])] as { value: EnforcementAction; label: string }[]} />
                    {!canPermanentlyRemove(role) && <Text type="secondary">当前账号为 OPERATOR：可强制下架，不可永久移除、封禁或接受申诉恢复。</Text>}
                  </>
                )}
                {action !== 'NONE' && target?.listing && (
                  <div className="governance-form">
                    <Text type="secondary">处置必须填写原因类别、具体原因 1–1000 字、规则依据 1–500 字；证据仅为可选文本引用，不上传附件。</Text>
                    <label className="form-label" htmlFor="report-reason-code">原因类别</label>
                    <Select id="report-reason-code" value={reasonCode} onChange={(v) => { setReasonCode(v); resetEnforcementKey(); setFormError(''); }} style={{ width: '100%' }} disabled={submitting || enforcementDoneRef.current} options={GOV_REASON_OPTIONS} />
                    <label className="form-label" htmlFor="report-reason-detail">具体原因（1–1000 字）</label>
                    <TextArea id="report-reason-detail" rows={3} value={reasonDetail} maxLength={1000} showCount onChange={(e) => { setReasonDetail(e.target.value); resetEnforcementKey(); setFormError(''); }} disabled={submitting || enforcementDoneRef.current} placeholder="只填写纯文本，不输入 HTML/附件" />
                    <label className="form-label" htmlFor="report-rule-basis">规则依据（1–500 字）</label>
                    <TextArea id="report-rule-basis" rows={2} value={ruleBasis} maxLength={500} showCount onChange={(e) => { setRuleBasis(e.target.value); resetEnforcementKey(); setFormError(''); }} disabled={submitting || enforcementDoneRef.current} />
                    <label className="form-label" htmlFor="report-evidence">证据文本引用（可选，每行一条，最多 10 条，每条最多 500 字）</label>
                    <TextArea id="report-evidence" rows={2} value={evidenceText} onChange={(e) => { setEvidenceText(e.target.value); resetEnforcementKey(); setFormError(''); }} disabled={submitting || enforcementDoneRef.current} />
                  </div>
                )}
                {formError && <Alert className="governance-form-error" type="error" showIcon message={formError} />}
                <Space style={{ marginTop: 14 }}>
                  <Button type="primary" danger={action === 'permanently-remove' || action === 'force-delist'} loading={submitting} disabled={submitting} onClick={confirmAndSubmit}>{submitting ? '正在处理…' : action === 'NONE' ? '提交处理结论' : `确认${action === 'permanently-remove' ? '永久移除' : '强制下架'}并归档举报`}</Button>
                  <Button onClick={closeModal} disabled={submitting}>取消</Button>
                </Space>
              </div>
            )}
          </Space>
        )}
      </Modal>
    </Space>
  );
}
