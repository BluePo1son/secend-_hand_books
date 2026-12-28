import { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Modal, Select, Space, Table, Tag, Typography, type TableColumnsType } from 'antd';
import { EmptyState, ErrorState, LoadingState } from '../components/AsyncState';
import { useCursorList } from '../hooks/useCursorList';
import { navigate, parseHashLocation, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type { AdminReportItem, GovReasonCode, GovReportStatus, GovScanStatus } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { formatAdminTime } from '../utils/format';
import {
  GOV_REASON_OPTIONS, canBanUsers, canPermanentlyRemove, govReasonLabel, govReportStatusLabel, govScanStatusLabel,
  govTargetLabel, newIdempotencyKey, reportTargetSummary, validateEnforcementFields, validateResolutionNote,
} from '../utils/governance';
import { parseEnumParam, parsePageCount, parseUuidParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const { TextArea } = Input;
type EnforcementAction = 'NONE' | 'force-delist' | 'permanently-remove';
const REPORT_STATUSES = ['ALL', 'OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED'] as const;
const SCAN_STATUSES = ['ALL', 'PENDING', 'PASSED', 'FLAGGED'] as const;
type ReportStatusFilter = (typeof REPORT_STATUSES)[number];
type ScanStatusFilter = (typeof SCAN_STATUSES)[number];
interface ReportFilters { status?: GovReportStatus; scanStatus?: GovScanStatus }

export function ReportsPage({ query }: { query: RouteQuery }) {
  const { admin, handleSessionError } = useAuth();
  const role = admin!.role;
  const statusFilter = parseEnumParam<ReportStatusFilter>(query, 'status', REPORT_STATUSES, 'OPEN');
  const scanFilter = parseEnumParam<ScanStatusFilter>(query, 'scanStatus', SCAN_STATUSES, 'ALL');
  const pages = parsePageCount(query);
  const selectedId = parseUuidParam(query, 'id');
  const filters: ReportFilters = {
    ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
    ...(scanFilter === 'ALL' ? {} : { scanStatus: scanFilter }),
  };
  const list = useCursorList<AdminReportItem, ReportFilters>({
    filterKey: `status=${statusFilter};scan=${scanFilter}`,
    filters,
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit, status, scanStatus }) =>
      adminApi.listReports({
        ...(status ? { status } : {}),
        ...(scanStatus ? { scanStatus } : {}),
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '举报队列加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多举报失败，请重试',
  });
  const [reportedForId, setReportedForId] = useState<string | null>(null);
  const [resolutionStatus, setResolutionStatus] = useState<'RESOLVED' | 'DISMISSED'>('RESOLVED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [action, setAction] = useState<EnforcementAction>('NONE');
  const [reasonCode, setReasonCode] = useState<GovReasonCode>('FALSE_INFO');
  const [reasonDetail, setReasonDetail] = useState('');
  const [ruleBasis, setRuleBasis] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [enforcementKey, setEnforcementKey] = useState('');
  const [enforcementDone, setEnforcementDone] = useState(false);
  const selected = selectedId ? list.items.find((item) => item.id === selectedId) ?? null : null;

  const resetEnforcementKey = () => {
    setEnforcementKey('');
    setEnforcementDone(false);
  };

  const initializeForm = (record: AdminReportItem) => {
    setResolutionStatus('RESOLVED');
    setResolutionNote(record.resolutionNote ?? '');
    setAction('NONE');
    setReasonCode(record.reasonCode);
    setReasonDetail('');
    setRuleBasis('');
    setEvidenceText('');
    setFormError('');
    resetEnforcementKey();
  };

  useEffect(() => {
    if (!selectedId) {
      setReportedForId(null);
      return;
    }
    if (selected && reportedForId !== selected.id) {
      initializeForm(selected);
      setReportedForId(selected.id);
    }
  }, [selectedId, selected, reportedForId]);

  const currentQuery = (overrides: Record<string, string | number | undefined> = {}) => ({
    status: statusFilter,
    scanStatus: scanFilter,
    pages: pages > 1 ? pages : undefined,
    id: selectedId ?? undefined,
    ...overrides,
  });

  const changeStatus = (value: ReportStatusFilter) => {
    setFeedback(null);
    navigate('/reports', { status: value, scanStatus: scanFilter });
  };

  const changeScan = (value: ScanStatusFilter) => {
    setFeedback(null);
    navigate('/reports', { status: statusFilter, scanStatus: value });
  };

  const openReport = (record: AdminReportItem) => {
    initializeForm(record);
    setReportedForId(record.id);
    navigate('/reports', currentQuery({ id: record.id }));
  };

  const closeModal = () => {
    if (submitting) {
      return;
    }
    setReportedForId(null);
    navigate('/reports', currentQuery({ id: undefined }), { replace: true });
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      const latestId = parseHashLocation(window.location.hash).query.id;
      navigate(
        '/reports',
        currentQuery({ id: latestId, pages: loaded > 1 ? loaded : undefined }),
        { replace: true },
      );
    }
  };

  const submitResolution = async () => {
    if (!selected || !admin || submitting) {
      return;
    }
    const note = validateResolutionNote(resolutionNote);
    if (!note.ok) {
      setFormError(note.message);
      return;
    }
    const listing = selected.target?.listing ?? null;
    const enforce = resolutionStatus === 'RESOLVED' && action !== 'NONE' && listing;
    let fields: ReturnType<typeof validateEnforcementFields> | null = null;
    if (enforce) {
      fields = validateEnforcementFields({ reasonCode, reasonDetail, ruleBasis, evidenceText });
      if (!fields.ok) {
        setFormError(Object.values(fields.errors)[0] ?? '处置字段不合法');
        return;
      }
      if (action === 'permanently-remove' && !canPermanentlyRemove(role)) {
        setFormError('仅超级管理员可永久移除书目');
        return;
      }
    }
    if (action === 'permanently-remove' && !enforce) {
      setFormError('永久移除需要有效的书目目标');
      return;
    }
    list.invalidate();
    setSubmitting(true);
    setFormError('');
    let completed = enforcementDone;
    let enforcedMessage = '';
    let key = enforcementKey;
    try {
      if (enforce && listing && fields?.ok && !completed) {
        if (!key) {
          key = newIdempotencyKey();
          setEnforcementKey(key);
        }
        const result = await adminApi.enforceListing(
          listing.id,
          action as 'force-delist' | 'permanently-remove',
          fields.value,
          key,
          selected.id,
        );
        completed = true;
        setEnforcementDone(true);
        enforcedMessage = `已执行${govTargetLabel('LISTING')}处置 ${result.caseType === 'PERMANENT_REMOVE' ? '永久移除' : '强制下架'}（处置单 ${result.id}）`;
      }
      await adminApi.resolveReport(selected.id, { status: resolutionStatus, resolutionNote: note.value });
      setFeedback({ type: 'success', text: `${enforcedMessage ? `${enforcedMessage}；` : ''}举报已${resolutionStatus === 'RESOLVED' ? '处理并归档' : '判定不成立'}，队列已刷新。` });
      setReportedForId(null);
      navigate('/reports', currentQuery({ id: undefined }), { replace: true });
      list.refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      const message = formatAdminError(error, '举报处理失败，请稍后重试');
      const failureMessage = completed ? `书目处置已成功，但举报归档失败：${message}` : message;
      setFormError(failureMessage);
      setFeedback({ type: 'error', text: failureMessage });
      list.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const confirmAndSubmit = () => {
    if (submitting) {
      return;
    }
    const enforcing = !enforcementDone && resolutionStatus === 'RESOLVED' && action !== 'NONE' && Boolean(selected?.target?.listing);
    if (enforcing) {
      Modal.confirm({
        title: action === 'permanently-remove' ? '确认永久移除书目？' : '确认强制下架书目？',
        content: '将按当前填写的原因、依据与文本引用执行处置，并同步取消该书生效预约、会话转为只读；不会自动回售。确认继续？',
        okText: '确认执行',
        cancelText: '再检查',
        okButtonProps: { danger: true },
        onOk: () => submitResolution(),
      });
      return;
    }
    const dismissing = resolutionStatus === 'DISMISSED';
    Modal.confirm({
      title: dismissing ? '确认判定举报不成立？' : '确认归档该举报？',
      content: dismissing
        ? '提交后该举报进入“不成立”终态，不会执行书目处置或自动处罚，且不能再次处理。确认继续？'
        : '提交后该举报进入“已处理”终态，本次不执行书目处置；归档后不能再次处理。确认继续？',
      okText: dismissing ? '确认不成立' : '确认归档',
      cancelText: '再检查',
      okButtonProps: { danger: true },
      onOk: () => submitResolution(),
    });
  };

  const goUserGovernance = (
    id: string,
    nickname: string | undefined,
    status: 'ACTIVE' | 'BANNED' | undefined,
    source: 'report-user' | 'report-seller',
  ) => {
    if (!canBanUsers(role)) {
      return;
    }
    const sourceLabel = source === 'report-user' ? '举报目标用户' : '举报书目卖家';
    navigate(
      '/enforcement',
      { id, source },
      { state: { governanceTarget: { id, nickname, status, source: sourceLabel } } },
    );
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
          <div><h1 className="page-heading">举报与处置</h1><p className="page-description">查看举报原文与目标摘要，核实后归档、判定不成立或执行书目处置。FLAGGED 仅提示优先复核，不会自动处罚；原文按纯文本只读显示。</p></div>
          <Space wrap>
            <Select aria-label="举报状态筛选" value={statusFilter} onChange={changeStatus} style={{ width: 142 }} options={[{ value: 'ALL', label: '全部状态' }, { value: 'OPEN', label: '待处理' }, { value: 'IN_REVIEW', label: '复核中' }, { value: 'RESOLVED', label: '已处理' }, { value: 'DISMISSED', label: '不成立' }]} />
            <Select aria-label="扫描标记筛选" value={scanFilter} onChange={changeScan} style={{ width: 154 }} options={[{ value: 'ALL', label: '全部扫描标记' }, { value: 'FLAGGED', label: 'FLAGGED 优先复核' }, { value: 'PENDING', label: '待扫描' }, { value: 'PASSED', label: '已通过' }]} />
            <Button onClick={list.refresh} loading={list.loading}>刷新队列</Button>
          </Space>
        </div>
      </Card>
      {feedback && <Alert className="page-alert" type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} />}
      {list.loadMoreError && <ErrorState title="加载更多失败" message={list.loadMoreError} onRetry={() => void loadMore()} retryText="重试加载更多" />}
      {list.loadError && !list.loading ? (
        <ErrorState title="举报队列加载失败" message={list.loadError} onRetry={list.refresh} />
      ) : (
        <Card className="page-card table-card">
          <Table<AdminReportItem> rowKey="id" columns={columns} dataSource={list.items} loading={list.loading} pagination={false} locale={{ emptyText: list.loading ? <LoadingState description="正在加载举报队列…" /> : <EmptyState description="当前筛选条件下暂无举报" /> }} scroll={{ x: 1050 }} />
          {list.nextCursor && <div className="pagination-footer"><Button onClick={() => void loadMore()} loading={list.loadingMore} disabled={list.loadingMore || list.loading}>加载更多</Button></div>}
        </Card>
      )}
      <Modal open={selectedId !== null} title="举报详情与处置" width={760} onCancel={closeModal} footer={null} destroyOnHidden>
        {!selected ? (
          <Space direction="vertical" size="middle">
            {list.loading ? <LoadingState description="正在定位举报详情…" /> : <Alert type="warning" showIcon message="当前结果中未找到该举报" description="该记录可能不在当前筛选条件或已加载页中。请调整筛选、继续加载，或通过实际所在的队列打开详情。" />}
            {!list.loading && <Button onClick={closeModal}>关闭</Button>}
          </Space>
        ) : (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Space wrap><Tag color={selected.needsPriorityReview ? 'red' : 'default'}>{selected.needsPriorityReview ? 'FLAGGED · 建议优先复核（非处罚结论）' : `扫描：${govScanStatusLabel(selected.scanStatus)}`}</Tag><Tag>{govReportStatusLabel(selected.status)}</Tag><Text className="mono-small">举报 ID：{selected.id}</Text></Space>
            <div className="detail-block"><Text strong>目标公开摘要（{govTargetLabel(selected.targetType)}）</Text><Paragraph className="table-paragraph">{reportTargetSummary(selected)}</Paragraph><Text className="mono-small">targetId：{selected.targetId}</Text></div>
            {target?.message && <div className="detail-block"><Text strong>被举报消息原文（仅授权运营可见，不删除）</Text><Paragraph className="table-paragraph">{target.message.body ?? '（非文本消息或正文为空）'}</Paragraph><Text className="mono-small">消息 #{target.message.id} · 会话 {target.message.conversationId} · 发送者 {target.message.actorUserId} · {formatAdminTime(target.message.createdAt)}</Text></div>}
            <div className="detail-block"><Text strong>举报原因与说明（纯文本）</Text><Paragraph className="table-paragraph">原因：{govReasonLabel(selected.reasonCode)}</Paragraph><Paragraph className="table-paragraph">{selected.detail || '（无补充说明）'}</Paragraph><Text type="secondary">举报人：{selected.reporter ? `${selected.reporter.nickname}（${selected.reporter.id}）` : '公开账号不可用'} · 提交 {formatAdminTime(selected.createdAt)}</Text></div>
            {selected.handledAt && <Alert type="info" showIcon message={`已处理：${govReportStatusLabel(selected.status)} · ${formatAdminTime(selected.handledAt)}`} description={<Paragraph className="table-paragraph">{selected.resolutionNote || '（无结论）'}</Paragraph>} />}
            {!pending && selected.resolutionNote && !selected.handledAt && <div className="detail-block"><Text strong>处理结论</Text><Paragraph className="table-paragraph">{selected.resolutionNote}</Paragraph></div>}
            {canBanUsers(role) && target?.user && <Button onClick={() => goUserGovernance(target.user!.id, target.user!.nickname, target.user!.status, 'report-user')}>前往账号治理（{target.user.nickname}）</Button>}
            {canBanUsers(role) && target?.listing?.sellerId && <Button onClick={() => goUserGovernance(target.listing!.sellerId, undefined, undefined, 'report-seller')}>治理该卖家账号（Seller ID）</Button>}
            {pending && (
              <div className="detail-block">
                <Text strong>填写处理结论并执行</Text>
                <label className="form-label" htmlFor="report-resolution-status">举报结论</label>
                <Select id="report-resolution-status" value={resolutionStatus} onChange={(v) => { setResolutionStatus(v); if (v === 'DISMISSED') { setAction('NONE'); resetEnforcementKey(); } setFormError(''); }} style={{ width: '100%' }} disabled={submitting || enforcementDone} options={[{ value: 'RESOLVED', label: '成立/已核实 → 已处理（RESOLVED）' }, { value: 'DISMISSED', label: '不成立 → 不成立（DISMISSED；不得处置书目）' }]} />
                <label className="form-label" htmlFor="report-resolution-note">处理结论说明（1–500 字，纯文本）</label>
                <TextArea id="report-resolution-note" rows={3} value={resolutionNote} maxLength={500} showCount onChange={(e) => { setResolutionNote(e.target.value); setFormError(''); }} disabled={submitting} placeholder="说明核实情况与结论；链接按纯文本保存显示" />
                {resolutionStatus === 'RESOLVED' && target?.listing && (
                  <>
                    <label className="form-label" htmlFor="report-enforcement-action">书目处置（可选；需先核实举报成立）</label>
                    <Select id="report-enforcement-action" value={action} onChange={(v) => { setAction(v); resetEnforcementKey(); setFormError(''); }} style={{ width: '100%' }} disabled={submitting || enforcementDone} options={[{ value: 'NONE', label: '不执行书目处置（仅归档举报）' }, { value: 'force-delist', label: '强制下架书目（同步取消生效预约、会话只读；不回售）' }, ...(canPermanentlyRemove(role) ? [{ value: 'permanently-remove', label: '永久移除书目（仅超级管理员；同步取消生效预约、不回售）' }] : [])] as { value: EnforcementAction; label: string }[]} />
                    {!canPermanentlyRemove(role) && <Text type="secondary">当前账号为运营人员：可强制下架，不可永久移除、封禁或接受申诉恢复。</Text>}
                  </>
                )}
                {action !== 'NONE' && target?.listing && (
                  <div className="governance-form">
                    <Text type="secondary">处置必须填写原因类别、具体原因 1–1000 字、规则依据 1–500 字；证据仅为可选文本引用，不上传附件。</Text>
                    <label className="form-label" htmlFor="report-reason-code">原因类别</label>
                    <Select id="report-reason-code" value={reasonCode} onChange={(v) => { setReasonCode(v); resetEnforcementKey(); setFormError(''); }} style={{ width: '100%' }} disabled={submitting || enforcementDone} options={GOV_REASON_OPTIONS} />
                    <label className="form-label" htmlFor="report-reason-detail">具体原因（1–1000 字）</label>
                    <TextArea id="report-reason-detail" rows={3} value={reasonDetail} maxLength={1000} showCount onChange={(e) => { setReasonDetail(e.target.value); resetEnforcementKey(); setFormError(''); }} disabled={submitting || enforcementDone} placeholder="只填写纯文本，不输入 HTML/附件" />
                    <label className="form-label" htmlFor="report-rule-basis">规则依据（1–500 字）</label>
                    <TextArea id="report-rule-basis" rows={2} value={ruleBasis} maxLength={500} showCount onChange={(e) => { setRuleBasis(e.target.value); resetEnforcementKey(); setFormError(''); }} disabled={submitting || enforcementDone} />
                    <label className="form-label" htmlFor="report-evidence">证据文本引用（可选，每行一条，最多 10 条，每条最多 500 字）</label>
                    <TextArea id="report-evidence" rows={2} value={evidenceText} onChange={(e) => { setEvidenceText(e.target.value); resetEnforcementKey(); setFormError(''); }} disabled={submitting || enforcementDone} />
                  </div>
                )}
                {formError && <Alert className="governance-form-error" type="error" showIcon message={formError} />}
                <Space style={{ marginTop: 14 }}>
                  <Button type="primary" danger={action === 'permanently-remove' || action === 'force-delist'} loading={submitting} disabled={submitting} onClick={confirmAndSubmit}>{submitting ? '正在处理…' : enforcementDone ? '仅重试归档举报' : action === 'NONE' ? '提交处理结论' : `确认${action === 'permanently-remove' ? '永久移除' : '强制下架'}并归档举报`}</Button>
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
