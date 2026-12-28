import { useState } from 'react';
import { Alert, Button, Card, Input, Modal, Radio, Select, Space, Table, Tag, Typography, type TableColumnsType } from 'antd';
import { EmptyState, ErrorState, LoadingState } from '../components/AsyncState';
import { useCursorList } from '../hooks/useCursorList';
import { navigate, parseHashLocation, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type { AdminAppealItem, GovAppealStatus, GovRestorationStatus, GovScanStatus } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { formatAdminTime } from '../utils/format';
import {
  appealListingSummary, canBanUsers, govAppealStatusLabel, govCaseStatusLabel, govCaseTypeLabel, govReasonLabel,
  govRestorationLabel, govScanStatusLabel, isSuperAdmin, validateDecisionForm,
} from '../utils/governance';
import { parseEnumParam, parsePageCount, parseUuidParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const { TextArea } = Input;
const APPEAL_STATUSES = ['ALL', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED'] as const;
const SCAN_STATUSES = ['ALL', 'PENDING', 'PASSED', 'FLAGGED'] as const;
type AppealStatusFilter = (typeof APPEAL_STATUSES)[number];
type ScanStatusFilter = (typeof SCAN_STATUSES)[number];
interface AppealFilters { status?: GovAppealStatus; scanStatus?: GovScanStatus }

export function AppealsPage({ query }: { query: RouteQuery }) {
  const { admin, handleSessionError } = useAuth();
  const role = admin!.role;
  const statusFilter = parseEnumParam<AppealStatusFilter>(query, 'status', APPEAL_STATUSES, 'SUBMITTED');
  const scanFilter = parseEnumParam<ScanStatusFilter>(query, 'scanStatus', SCAN_STATUSES, 'ALL');
  const pages = parsePageCount(query);
  const selectedId = parseUuidParam(query, 'id');
  const filters: AppealFilters = {
    ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
    ...(scanFilter === 'ALL' ? {} : { scanStatus: scanFilter }),
  };
  const list = useCursorList<AdminAppealItem, AppealFilters>({
    filterKey: `status=${statusFilter};scan=${scanFilter}`,
    filters,
    pages,
    pageSize: 20,
    getKey: (item) => item.id,
    fetchPage: ({ cursor, limit, status, scanStatus }) =>
      adminApi.listAppeals({
        ...(status ? { status } : {}),
        ...(scanStatus ? { scanStatus } : {}),
        ...(cursor ? { cursor } : {}),
        limit,
      }),
    onSessionError: handleSessionError,
    loadErrorMessage: '申诉列表加载失败，请稍后重试',
    loadMoreErrorMessage: '加载更多申诉失败，请重试',
  });
  const [lastUpdated, setLastUpdated] = useState<AdminAppealItem | null>(null);
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [decisionType, setDecisionType] = useState<'ACCEPTED' | 'REJECTED'>('REJECTED');
  const [restorationStatus, setRestorationStatus] = useState<GovRestorationStatus>('ON_SALE');
  const [decisionNote, setDecisionNote] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const selected = selectedId
    ? list.items.find((item) => item.id === selectedId) ?? (lastUpdated?.id === selectedId ? lastUpdated : null)
    : null;

  const currentQuery = (overrides: Record<string, string | number | undefined> = {}) => ({
    status: statusFilter,
    scanStatus: scanFilter,
    pages: pages > 1 ? pages : undefined,
    id: selectedId ?? undefined,
    ...overrides,
  });

  const changeStatus = (value: AppealStatusFilter) => {
    setFeedback(null);
    navigate('/appeals', { status: value, scanStatus: scanFilter });
  };

  const changeScan = (value: ScanStatusFilter) => {
    setFeedback(null);
    navigate('/appeals', { status: statusFilter, scanStatus: value });
  };

  const openDetail = (record: AdminAppealItem) => {
    setLastUpdated(null);
    setDecisionError('');
    setFeedback(null);
    navigate('/appeals', currentQuery({ id: record.id }));
  };

  const closeModal = () => {
    if (submitting) {
      return;
    }
    setLastUpdated(null);
    setDecisionOpen(false);
    navigate('/appeals', currentQuery({ id: undefined }), { replace: true });
  };

  const loadMore = async () => {
    const loaded = await list.loadMore();
    if (loaded !== null) {
      const latestId = parseHashLocation(window.location.hash).query.id;
      navigate(
        '/appeals',
        currentQuery({ id: latestId, pages: loaded > 1 ? loaded : undefined }),
        { replace: true },
      );
    }
  };

  const openDecision = (type: 'ACCEPTED' | 'REJECTED') => {
    setLastUpdated(null);
    setDecisionType(type);
    setRestorationStatus('ON_SALE');
    setDecisionNote('');
    setDecisionError('');
    setDecisionOpen(true);
  };

  const submitDecision = async () => {
    if (!selected || !admin || submitting) {
      return;
    }
    const validation = validateDecisionForm({
      decision: decisionType,
      decisionNote,
      restorationStatus: decisionType === 'ACCEPTED' ? restorationStatus : undefined,
      role,
    });
    if (!validation.ok || !validation.value) {
      setDecisionError(validation.message);
      return;
    }
    list.invalidate();
    setSubmitting(true);
    setDecisionError('');
    try {
      const updated = await adminApi.decideAppeal(selected.id, validation.value);
      setDecisionOpen(false);
      setLastUpdated(updated);
      setFeedback({
        type: 'success',
        text: decisionType === 'ACCEPTED'
          ? `申诉已接受并记录恢复结果：${govRestorationLabel(restorationStatus)}。队列与记录已刷新，以服务端为准。`
          : '申诉已驳回，处置继续生效；学生可在原处置记录查看复核结果。',
      });
      setRestorationStatus('ON_SALE');
      setDecisionNote('');
      list.refresh();
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      const message = formatAdminError(error, '申诉复核失败，请稍后重试');
      setDecisionError(message);
      setFeedback({ type: 'error', text: message });
      list.refresh();
    } finally {
      setSubmitting(false);
    }
  };

  const goUserGovernance = (appeal: AdminAppealItem) => {
    if (!canBanUsers(role)) {
      return;
    }
    const targetId = appeal.appellant.id;
    navigate(
      '/enforcement',
      { id: targetId, source: 'appeal' },
      { state: { governanceTarget: { id: targetId, nickname: appeal.appellant.nickname, status: appeal.appellant.status, source: '申诉人' } } },
    );
  };

  const columns: TableColumnsType<AdminAppealItem> = [
    { title: '状态 / 扫描', key: 'status', width: 170, render: (_, r) => <Space direction="vertical" size={2}><Tag color={r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' ? 'gold' : r.status === 'ACCEPTED' ? 'green' : 'default'}>{govAppealStatusLabel(r.status)}</Tag><Tag color={r.needsPriorityReview ? 'red' : 'default'}>{r.needsPriorityReview ? 'FLAGGED · 优先复核' : govScanStatusLabel(r.scanStatus)}</Tag></Space> },
    { title: '申诉人 / 申诉说明', key: 'appellant', render: (_, r) => <Space direction="vertical" size={6}><Text strong>{r.appellant.nickname} · <Tag color={r.appellant.status === 'BANNED' ? 'red' : 'green'}>{r.appellant.status}</Tag></Text><Text className="mono-small">{r.appellantUserId}</Text><Paragraph className="table-paragraph" ellipsis={{ rows: 3, expandable: true, symbol: '展开' }}>{r.statement}</Paragraph></Space> },
    { title: '处置单 / 书目', key: 'case', width: 280, render: (_, r) => <Space direction="vertical" size={3}><Text strong>{r.listing.title}</Text><Text>{appealListingSummary(r)}</Text><Text type="secondary">原处置原因：{govReasonLabel(r.case.reasonCode)}</Text><Text className="mono-small">申诉 {r.id} · 处置单 {r.case.id}</Text></Space> },
    { title: '提交 / 复核时间', key: 'time', width: 185, render: (_, r) => <Space direction="vertical" size={2}><Text>{formatAdminTime(r.createdAt)}</Text><Text type="secondary">复核：{formatAdminTime(r.decidedAt)}</Text></Space> },
    { title: '操作', key: 'action', width: 130, render: (_, r) => <Button type={r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' ? 'primary' : 'default'} onClick={() => openDetail(r)}>{r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW' ? '查看并复核' : '查看详情'}</Button> },
  ];

  const pending = selected ? selected.status === 'SUBMITTED' || selected.status === 'UNDER_REVIEW' : false;
  const superAdmin = isSuperAdmin(role);

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <div className="page-heading-row">
          <div><h1 className="page-heading">申诉复核</h1><p className="page-description">查看申诉说明、处置原因、规则依据、文本证据与扫描标记。运营人员可查看并驳回；仅超级管理员可接受申诉并选择恢复在售或恢复为强制下架。最终结果以服务端校验为准。</p></div>
          <Space wrap>
            <Select aria-label="申诉状态筛选" value={statusFilter} onChange={changeStatus} style={{ width: 150 }} options={[{ value: 'ALL', label: '全部状态' }, { value: 'SUBMITTED', label: '已提交' }, { value: 'UNDER_REVIEW', label: '复核中' }, { value: 'ACCEPTED', label: '已通过' }, { value: 'REJECTED', label: '已驳回' }]} />
            <Select aria-label="申诉扫描标记筛选" value={scanFilter} onChange={changeScan} style={{ width: 158 }} options={[{ value: 'ALL', label: '全部扫描标记' }, { value: 'FLAGGED', label: 'FLAGGED 优先复核' }, { value: 'PENDING', label: '待扫描' }, { value: 'PASSED', label: '已通过' }]} />
            <Button onClick={list.refresh} loading={list.loading}>刷新列表</Button>
          </Space>
        </div>
      </Card>
      {feedback && <Alert className="page-alert" type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} />}
      {list.loadMoreError && <ErrorState title="加载更多失败" message={list.loadMoreError} onRetry={() => void loadMore()} retryText="重试加载更多" />}
      {list.loadError && !list.loading ? (
        <ErrorState title="申诉列表加载失败" message={list.loadError} onRetry={list.refresh} />
      ) : (
        <Card className="page-card table-card">
          <Table<AdminAppealItem> rowKey="id" columns={columns} dataSource={list.items} loading={list.loading} pagination={false} locale={{ emptyText: list.loading ? <LoadingState description="正在加载申诉列表…" /> : <EmptyState description="当前筛选条件下暂无申诉" /> }} scroll={{ x: 1100 }} />
          {list.nextCursor && <div className="pagination-footer"><Button onClick={() => void loadMore()} loading={list.loadingMore} disabled={list.loadingMore || list.loading}>加载更多</Button></div>}
        </Card>
      )}

      <Modal open={selectedId !== null && !decisionOpen} title="申诉与处置详情" width={780} onCancel={closeModal} footer={null} destroyOnHidden>
        {!selected ? (
          <Space direction="vertical" size="middle">
            {list.loading ? <LoadingState description="正在定位申诉详情…" /> : <Alert type="warning" showIcon message="当前结果中未找到该申诉" description="该记录可能不在当前筛选条件或已加载页中。请调整筛选、继续加载，或通过实际所在的队列打开详情。" />}
            {!list.loading && <Button onClick={closeModal}>关闭</Button>}
          </Space>
        ) : (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Space wrap><Tag color={selected.needsPriorityReview ? 'red' : 'default'}>{selected.needsPriorityReview ? 'FLAGGED · 建议优先复核（非结论）' : `扫描：${govScanStatusLabel(selected.scanStatus)}`}</Tag><Tag>{govAppealStatusLabel(selected.status)}</Tag><Text className="mono-small">申诉 {selected.id}</Text></Space>
            <div className="detail-block">
              <Text strong>申诉人公开摘要</Text>
              <Paragraph className="table-paragraph">{selected.appellant.nickname} · 状态 {selected.appellant.status} · ID {selected.appellant.id}</Paragraph>
              {superAdmin && <Button size="small" onClick={() => goUserGovernance(selected)}>前往账号治理</Button>}
              <Text type="secondary">封禁/解封仅超级管理员；解封不会自动恢复已处置书目。</Text>
            </div>
            <div className="detail-block">
              <Text strong>申诉说明（纯文本）</Text>
              <Paragraph className="table-paragraph">{selected.statement}</Paragraph>
              {selected.evidenceRefs.length > 0 && <><Text strong>申诉文本引用（只读、不可点击）</Text>{selected.evidenceRefs.map((ref, i) => <Paragraph key={`${i}-${ref}`} className="table-paragraph evidence-line">{ref}</Paragraph>)}</>}
              <Text type="secondary">提交 {formatAdminTime(selected.createdAt)} · 复核 {formatAdminTime(selected.decidedAt)}</Text>
            </div>
            <div className="detail-block">
              <Text strong>对应处置单与书目摘要</Text>
              <Paragraph className="table-paragraph">{selected.listing.title} · 书目当前 {selected.listing.status} · 处置 {govCaseTypeLabel(selected.case.caseType)} / {govCaseStatusLabel(selected.case.status)}</Paragraph>
              <Text className="mono-small">处置单 {selected.case.id} · 书目 {selected.case.listingId} · 原处置前状态 {selected.case.previousListingStatus} · 处置 {formatAdminTime(selected.case.createdAt)}{selected.case.revokedAt ? ` · 撤销 ${formatAdminTime(selected.case.revokedAt)}` : ''}</Text>
            </div>
            <div className="detail-block">
              <Text strong>处置原因、规则依据与证据文本</Text>
              <Paragraph className="table-paragraph">原因类别：{govReasonLabel(selected.case.reasonCode)}</Paragraph>
              <Paragraph className="table-paragraph">具体原因：{selected.case.reasonDetail}</Paragraph>
              <Paragraph className="table-paragraph">规则依据：{selected.case.ruleBasis}</Paragraph>
              {selected.case.evidenceRefs.length > 0 ? selected.case.evidenceRefs.map((ref, i) => <Paragraph key={`${i}-${ref}`} className="table-paragraph evidence-line">{ref}</Paragraph>) : <Text type="secondary">无文本证据引用。</Text>}
              <Text type="secondary">证据仅为文本引用，不上传附件、不自动打开链接。</Text>
            </div>
            {(selected.status === 'ACCEPTED' || selected.status === 'REJECTED') && <Alert type={selected.status === 'ACCEPTED' ? 'success' : 'info'} showIcon message={`复核结果：${govAppealStatusLabel(selected.status)}${selected.resultingStatus ? ` · ${govRestorationLabel(selected.resultingStatus)}` : ''}`} description={<Paragraph className="table-paragraph">{selected.decisionNote || '（无复核说明）'}</Paragraph>} />}
            {pending && (
              <Space wrap>
                <Button danger onClick={() => openDecision('REJECTED')} disabled={submitting}>驳回申诉并填写结果说明</Button>
                {superAdmin && <Button type="primary" onClick={() => openDecision('ACCEPTED')} disabled={submitting}>接受申诉并恢复…（仅超级管理员）</Button>}
                {!superAdmin && <Text type="secondary">当前为运营人员：仅可驳回申诉，不能接受或执行最终恢复。</Text>}
              </Space>
            )}
          </Space>
        )}
      </Modal>

      <Modal open={decisionOpen} title={decisionType === 'ACCEPTED' ? '接受申诉并执行恢复（不可轻易撤销）' : '驳回申诉'} width={580} onCancel={() => { if (!submitting) setDecisionOpen(false); }} footer={null} destroyOnHidden>
        {selected && (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Alert type={decisionType === 'ACCEPTED' ? 'warning' : 'info'} showIcon message={decisionType === 'ACCEPTED' ? '仅超级管理员可执行；服务端会校验角色、处置单状态与内容安全。恢复在售失败时可改用恢复为强制下架（整改）。' : '驳回后维持当前处置；学生可在原处置记录查看结果并可再次申诉。'} />
            <Text>申诉人：{selected.appellant.nickname} · 书目：{selected.listing.title} · 当前处置：{govCaseTypeLabel(selected.case.caseType)}/{govCaseStatusLabel(selected.case.status)}</Text>
            {decisionType === 'ACCEPTED' && (
              <div><Text strong>选择恢复结果（必须二选一）</Text><Radio.Group value={restorationStatus} onChange={(e) => { setRestorationStatus(e.target.value as GovRestorationStatus); setDecisionError(''); }} disabled={submitting} style={{ display: 'block', marginTop: 8 }}>
                <Radio value="ON_SALE">恢复在售（确认误判且内容重新校验合规）</Radio>
                <Radio value="FORCE_DELISTED">恢复为强制下架（需整改后再次复核）</Radio>
              </Radio.Group></div>
            )}
            <div>
              <label className="form-label" htmlFor="appeal-decision-note">{decisionType === 'ACCEPTED' ? '复核结果说明（1–500 字，必填）' : '驳回结果说明（1–500 字，必填）'}</label>
              <TextArea id="appeal-decision-note" rows={4} value={decisionNote} maxLength={500} showCount onChange={(e) => { setDecisionNote(e.target.value); setDecisionError(''); }} disabled={submitting} placeholder="纯文本结果说明；链接不会变成可点击" />
            </div>
            {decisionError && <Alert type="error" showIcon message={decisionError} />}
            <Space>
              <Button type="primary" danger={decisionType === 'REJECTED'} loading={submitting} disabled={submitting} onClick={() => void submitDecision()}>{submitting ? '正在提交复核…' : decisionType === 'ACCEPTED' ? `确认接受并${govRestorationLabel(restorationStatus)}` : '确认驳回申诉'}</Button>
              <Button onClick={() => setDecisionOpen(false)} disabled={submitting}>取消</Button>
            </Space>
          </Space>
        )}
      </Modal>
    </Space>
  );
}
