import { useState } from 'react';
import { Alert, Button, Card, Input, Modal, Select, Space, Table, Tag, Typography, type TableColumnsType } from 'antd';
import { useLatestResource } from '../hooks/useLatestResource';
import { navigate, readNavigationState, type GovernanceTargetState, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type {
  AdminUserDetail,
  AdminUserItem,
  EnforcementFieldsInput,
  GovReasonCode,
  GovRestorationStatus,
} from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import { formatAdminTime, verificationStatusLabel } from '../utils/format';
import { createLatestRequestCoordinator } from '../utils/latest-request';
import {
  GOV_REASON_OPTIONS, canBanUsers, govCaseTypeLabel, validateEnforcementFields, validateUserUuid,
  type GovernanceUserTarget,
} from '../utils/governance';
import { parseEnumParam, parseUuidParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const { TextArea } = Input;
const SOURCE_CODES = ['report-user', 'report-seller', 'appeal', 'search', 'manual'] as const;
type SourceCode = (typeof SOURCE_CODES)[number];
const SOURCE_LABELS: Record<SourceCode, string> = {
  'report-user': '举报目标用户',
  'report-seller': '举报书目卖家',
  appeal: '申诉人',
  search: '用户管理搜索',
  manual: '手动输入用户 UUID',
};

export function EnforcementPage({ query }: { query: RouteQuery }) {
  const { admin, handleSessionError } = useAuth();
  const role = admin!.role;
  const targetId = parseUuidParam(query, 'id');
  const sourceCode = parseEnumParam<SourceCode>(query, 'source', SOURCE_CODES, 'manual');
  const snapshot = readNavigationState()?.governanceTarget;
  const [resultTarget, setResultTarget] = useState<GovernanceUserTarget | null>(null);
  const [manualId, setManualId] = useState('');
  const [manualError, setManualError] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [banOpen, setBanOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState<GovReasonCode>('FRAUD');
  const [reasonDetail, setReasonDetail] = useState('');
  const [ruleBasis, setRuleBasis] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<{ affectedListingIds: string[]; restoredListingIds: string[]; alreadyBanned?: boolean; alreadyActive?: boolean; caseTypes: string[]; restoration: GovRestorationStatus | null } | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<AdminUserItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searched, setSearched] = useState(false);
  const [searchRequests] = useState(createLatestRequestCoordinator);

  const userResource = useLatestResource<AdminUserDetail>({
    resourceKey: `enforcement-user:${targetId ?? ''}`,
    enabled: canBanUsers(role) && Boolean(targetId),
    load: () => adminApi.getAdminUser(targetId as string),
    onSessionError: handleSessionError,
    fallbackMessage: '用户最新摘要加载失败，请稍后重试',
  });

  if (!canBanUsers(role)) {
    return <Card className="page-card forbidden-card"><h1 className="page-heading">403 · 无权限访问账号治理</h1><p className="page-description">封禁/解封仅超级管理员可执行；本页不会发送任何治理请求。</p></Card>;
  }

  const snapshotMatches = Boolean(targetId && snapshot && snapshot.id.toLowerCase() === targetId);
  const detail = userResource.data;
  const detailMatches = Boolean(targetId && detail && detail.id.toLowerCase() === targetId);
  const resultMatches = Boolean(targetId && resultTarget && resultTarget.id.toLowerCase() === targetId);
  const target: GovernanceUserTarget | null = !targetId
    ? null
    : resultMatches && resultTarget
      ? resultTarget
      : detailMatches && detail
        ? {
            id: detail.id,
            nickname: detail.nickname,
            status: detail.status,
            source: snapshotMatches && snapshot ? snapshot.source || SOURCE_LABELS[sourceCode] : SOURCE_LABELS[sourceCode],
          }
        : snapshotMatches && snapshot
          ? { ...snapshot, source: snapshot.source || SOURCE_LABELS[sourceCode] }
          : { id: targetId, source: SOURCE_LABELS[sourceCode] };

  const handleSearch = async (value: string) => {
    const keyword = value.trim();
    const token = searchRequests.begin();
    setSearchError('');
    setSearched(false);
    if (!keyword) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    try {
      const page = await adminApi.listAdminUsers({ q: keyword, limit: 10 });
      if (!searchRequests.isCurrent(token)) {
        return;
      }
      setSearchResults(page.items);
      setSearched(true);
    } catch (error) {
      if (!searchRequests.isCurrent(token)) {
        return;
      }
      if (handleSessionError(error)) {
        return;
      }
      setSearchResults([]);
      setSearchError(formatAdminError(error, '搜索用户失败，请稍后重试'));
    } finally {
      if (searchRequests.isCurrent(token)) {
        setSearching(false);
      }
    }
  };

  const selectTarget = (row: AdminUserItem) => {
    searchRequests.invalidate();
    setSearching(false);
    setFeedback(null);
    setLastResult(null);
    setResultTarget(null);
    setSearchResults([]);
    setSearched(false);
    navigate('/enforcement', { id: row.id, source: 'search' });
  };

  const searchColumns: TableColumnsType<AdminUserItem> = [
    {
      title: '用户',
      key: 'user',
      width: 240,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          <Text strong>{row.nickname}</Text>
          <Text className="mono-small">{row.id}</Text>
        </Space>
      ),
    },
    {
      title: '脱敏学号',
      key: 'studentId',
      width: 130,
      render: (_, row) => row.studentIdMasked ?? '—',
    },
    {
      title: '账号状态',
      key: 'status',
      width: 100,
      render: (_, row) => (
        <Tag color={row.status === 'ACTIVE' ? 'green' : 'red'}>{row.status === 'ACTIVE' ? '正常' : '已封禁'}</Tag>
      ),
    },
    {
      title: '认证状态',
      key: 'verification',
      width: 100,
      render: (_, row) => verificationStatusLabel(row.campusVerificationStatus),
    },
    {
      title: '统计（书目/在售/举报/被举报/申诉）',
      key: 'counts',
      width: 230,
      render: (_, row) =>
        `${row.counts.listings} / ${row.counts.onSaleListings} / ${row.counts.reportsMade} / ${row.counts.reportsAgainst} / ${row.counts.appealsMade}`,
    },
    {
      title: '操作',
      key: 'actions',
      width: 100,
      render: (_, row) => (
        <Button size="small" onClick={() => selectTarget(row)}>
          设为目标
        </Button>
      ),
    },
  ];

  const replaceTargetState = (next: GovernanceTargetState) => {
    navigate('/enforcement', { id: next.id, source: sourceCode }, { replace: true, state: { governanceTarget: next } });
  };

  const chooseManual = () => {
    const checked = validateUserUuid(manualId);
    if (!checked.ok) {
      setManualError(checked.message);
      return;
    }
    setManualError('');
    setFeedback(null);
    setLastResult(null);
    setResultTarget(null);
    navigate('/enforcement', { id: checked.value, source: 'manual' });
  };

  const openBan = () => {
    setReasonCode('FRAUD');
    setReasonDetail('');
    setRuleBasis('');
    setEvidenceText('');
    setFormError('');
    setBanOpen(true);
  };

  const submitBan = async (userId: string, fields: EnforcementFieldsInput) => {
    if (!target || submitting) {
      return;
    }
    setSubmitting(true);
    setFormError('');
    setFeedback(null);
    try {
      const result = await adminApi.banUser(userId, fields);
      const next: GovernanceUserTarget = { ...target, id: result.user.id, nickname: result.user.nickname, status: result.user.status };
      setResultTarget(next);
      replaceTargetState({ id: next.id, nickname: next.nickname, status: next.status, source: next.source });
      setBanOpen(false);
      userResource.refresh();
      setLastResult({ affectedListingIds: result.affectedListingIds, restoredListingIds: [], alreadyBanned: result.alreadyBanned, caseTypes: result.affectedCases.map((c) => govCaseTypeLabel(c.caseType)), restoration: null });
      setFeedback({ type: result.alreadyBanned ? 'warning' : 'success', text: result.alreadyBanned ? `账号 ${result.user.nickname} 已处于封禁状态，未重复执行封禁。` : `已封禁账号 ${result.user.nickname}；其相关书目已下架，生效预约已取消，相关会话转为只读。解封不会自动恢复书目。` });
    } catch (error) {
      if (handleSessionError(error)) {
        return;
      }
      setFormError(formatAdminError(error, '封禁账号失败，请稍后重试'));
    } finally {
      setSubmitting(false);
    }
  };

  const requestBan = () => {
    if (!target || submitting) {
      return;
    }
    const checked = validateUserUuid(target.id);
    if (!checked.ok) {
      setFormError(checked.message);
      return;
    }
    const fields = validateEnforcementFields({ reasonCode, reasonDetail, ruleBasis, evidenceText });
    if (!fields.ok) {
      setFormError(Object.values(fields.errors)[0] ?? '请完整填写处置字段');
      return;
    }
    const label = target.nickname ? `${target.nickname}（${checked.value}）` : checked.value;
    Modal.confirm({
      title: '确认封禁该账号？',
      content: `将对 ${label} 执行封禁。封禁后该账号不能发布、留言或交易，其在售书目将被强制下架，生效预约将被取消且不回售。确认执行？`,
      okText: '确认封禁账号',
      cancelText: '返回检查',
      okButtonProps: { danger: true },
      onOk: () => submitBan(checked.value, fields.value),
    });
  };

  const confirmUnban = () => {
    if (!target || submitting) {
      return;
    }
    const checked = validateUserUuid(target.id);
    if (!checked.ok) {
      setFeedback({ type: 'error', text: checked.message });
      return;
    }
    const label = target.nickname ? `${target.nickname}（${checked.value}）` : checked.value;
    Modal.confirm({
      title: '确认解封该账号？',
      content: `解封只恢复 ${label} 的账号状态，不会自动恢复任何被处置书目或取消的预约；卖家仍需按申诉复核流程由运营恢复。确认解封？`,
      okText: '确认解封',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        setSubmitting(true);
        setFeedback(null);
        try {
          const result = await adminApi.unbanUser(checked.value);
          const next: GovernanceUserTarget = { ...target, id: result.user.id, nickname: result.user.nickname, status: result.user.status };
          setResultTarget(next);
          replaceTargetState({ id: next.id, nickname: next.nickname, status: next.status, source: next.source });
          userResource.refresh();
          setLastResult({ affectedListingIds: [], restoredListingIds: result.restoredListingIds, alreadyActive: result.alreadyActive, caseTypes: [], restoration: null });
          setFeedback({ type: result.alreadyActive ? 'warning' : 'success', text: result.alreadyActive ? `账号 ${result.user.nickname} 已处于正常状态，未重复解封。` : `已解除 ${result.user.nickname} 的封禁；不会自动恢复已处置书目，恢复在售须走申诉复核。` });
        } catch (error) {
          if (handleSessionError(error)) {
            return;
          }
          setFeedback({ type: 'error', text: formatAdminError(error, '解封账号失败，请稍后重试') });
        } finally {
          setSubmitting(false);
        }
      },
    });
  };

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <h1 className="page-heading">账号治理</h1>
        <p className="page-description">仅超级管理员可封禁或解封。封禁必须填写原因类别、具体原因（1–1000 字）、规则依据（1–500 字）与可选文本引用；封禁会级联下架该账号在售或预约中的书目并取消生效预约，处置记录仍保留。解封不自动恢复任何书目。</p>
        <Alert className="governance-contract-note" type="info" showIcon message="可按昵称、脱敏学号或完整用户 UUID 搜索用户" description="搜索与目标摘要均为只读，不会修改账号状态；完整学号未在库中明文保存，无法反查。选定目标后以服务端最新摘要为准，刷新或分享链接时只保留目标 UUID；封禁/解封结果与时间可在审计日志的 USER_BANNED / USER_UNBANNED 记录中核对。" />
      </Card>
      {feedback && <Alert className="page-alert" type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} />}
      <Card className="page-card">
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Text strong>搜索用户（只读）</Text>
          <Space wrap>
            <Input.Search
              aria-label="搜索用户"
              placeholder="昵称 / 脱敏学号 / 完整用户 UUID"
              allowClear
              value={searchInput}
              onChange={(e) => { setSearchInput(e.target.value); setSearchError(''); }}
              onSearch={(value) => void handleSearch(value)}
              style={{ width: 380 }}
            />
            {searching && <Text type="secondary">搜索中…</Text>}
            <Text type="secondary">最多展示前 10 条匹配；点击「设为目标」后再执行封禁/解封。</Text>
          </Space>
          {searchError && <Alert type="error" showIcon message={searchError} />}
          {searchResults.length > 0 && (
            <Table<AdminUserItem>
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={searchResults}
              scroll={{ x: 1000 }}
              columns={searchColumns}
            />
          )}
          {searched && !searching && searchResults.length === 0 && !searchError && (
            <Text type="secondary">未找到匹配用户，请尝试完整用户 UUID 或更换关键词。</Text>
          )}

          <Text strong>治理目标</Text>
          {!target ? <Alert type="warning" showIcon message="尚未选择用户。请在上方搜索并设为目标，或从举报与处置（目标为 USER 或书目卖家）、申诉复核（申诉人）页进入，或在下方输入用户 UUID。" /> : (
            <div className="detail-block">
              <Space wrap><Tag color={target.status === 'BANNED' ? 'red' : target.status === 'ACTIVE' ? 'green' : 'default'}>{target.status === 'BANNED' ? '已封禁' : target.status === 'ACTIVE' ? '正常' : '状态待确认'}</Tag><Text strong>{target.nickname ?? '未提供昵称摘要'}</Text><Text type="secondary">来源：{target.source}</Text></Space>
              <Paragraph className="table-paragraph">用户 UUID：{target.id}</Paragraph>
              {detailMatches && detail ? (
                <div className="detail-grid">
                  <div><span className="detail-label">脱敏学号</span><span>{detail.studentIdMasked ?? '—'}</span></div>
                  <div><span className="detail-label">认证状态</span><span>{verificationStatusLabel(detail.campusVerificationStatus)}</span></div>
                  <div><span className="detail-label">注册时间</span><span>{formatAdminTime(detail.createdAt)}</span></div>
                  <div><span className="detail-label">封禁时间</span><span>{formatAdminTime(detail.bannedAt)}</span></div>
                  <div className="detail-wide"><span className="detail-label">封禁原因</span><span>{detail.bannedReason ?? '—'}</span></div>
                  <div><span className="detail-label">发布书目 / 在售</span><span>{detail.counts.listings} / {detail.counts.onSaleListings}</span></div>
                  <div><span className="detail-label">预约（买 / 卖）</span><span>{detail.counts.reservationsAsBuyer} / {detail.counts.reservationsAsSeller}</span></div>
                  <div><span className="detail-label">生效处置单</span><span>{detail.counts.activeCases}</span></div>
                  <div><span className="detail-label">举报（发起 / 被举报）</span><span>{detail.counts.reportsMade} / {detail.counts.reportsAgainst}</span></div>
                  <div><span className="detail-label">处置 / 申诉记录</span><span>{detail.enforcementCases.length} / {detail.appeals.length}（最近 20 条）</span></div>
                </div>
              ) : userResource.loading ? (
                <Text type="secondary">正在加载用户最新摘要…</Text>
              ) : userResource.error ? (
                <Alert type="warning" showIcon message={`未能加载用户最新摘要：${userResource.error}`} />
              ) : null}
              <Text type="secondary">当前状态来源：{target.status ? '服务端最新摘要或最近治理响应' : '当前链接未包含账号状态，请以操作后的服务端响应或审计日志为准'}；封禁时间可核对审计日志的 USER_BANNED createdAt。解封后不自动恢复已处置书目。</Text>
              <Space wrap style={{ marginTop: 12 }}>
                <Button danger type="primary" onClick={openBan} disabled={submitting}>{target.status === 'BANNED' ? '再次封禁（服务端幂等校验）' : '封禁账号…'}</Button>
                <Button onClick={confirmUnban} loading={submitting} disabled={submitting || target.status === 'ACTIVE'}>解封账号…</Button>
                <Button onClick={() => navigate('/users', { id: target.id })}>查看用户详情</Button>
                <Button onClick={() => navigate('/audit')}>查看审计日志</Button>
              </Space>
            </div>
          )}
          <div>
            <label className="form-label" htmlFor="governance-user-id">或直接输入已知用户 UUID（状态以服务端响应为准）</label>
            <Space wrap>
              <Input id="governance-user-id" style={{ width: 440, maxWidth: '100%' }} value={manualId} onChange={(e) => { setManualId(e.target.value); setManualError(''); }} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx（来自举报目标/申诉人/审计）" />
              <Button onClick={chooseManual}>使用该 UUID</Button>
            </Space>
            {manualError && <div className="governance-inline-error">{manualError}</div>}
          </div>
          {lastResult && (
            <Alert type="success" showIcon message="最近一次治理响应（服务端权威）" description={<Paragraph className="table-paragraph">{lastResult.alreadyBanned ? '账号已封禁，未重复处理。' : lastResult.alreadyActive ? '账号已正常，未重复处理。' : '治理请求已成功返回。'}{lastResult.affectedListingIds.length > 0 ? ` 受影响书目 ${lastResult.affectedListingIds.length} 本：${lastResult.affectedListingIds.join('、')}；生成处置：${lastResult.caseTypes.join('、') || '—'}。` : ''}{lastResult.restoredListingIds.length > 0 ? ` 自动恢复书目：${lastResult.restoredListingIds.join('、')}（解封不应自动恢复书目；请核对服务端结果）。` : ''} 解封不自动恢复已处置书目。</Paragraph>} />
          )}
        </Space>
      </Card>

      <Modal open={banOpen} title="封禁账号（仅超级管理员）" width={640} onCancel={() => { if (!submitting) setBanOpen(false); }} footer={null} destroyOnHidden>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert type="warning" showIcon message={`将对用户 ${target?.nickname ?? ''}（${target?.id ?? ''}）执行封禁。封禁后其所有在售、预约中或已预约书目将强制下架，生效预约取消，相关会话只读；该操作留审计，解封需另行人工执行。`} />
          <div><label className="form-label" htmlFor="ban-reason-code">原因类别</label><Select id="ban-reason-code" style={{ width: '100%' }} value={reasonCode} onChange={(v) => { setReasonCode(v); setFormError(''); }} disabled={submitting} options={GOV_REASON_OPTIONS} /></div>
          <div><label className="form-label" htmlFor="ban-reason-detail">具体原因（1–1000 字）</label><TextArea id="ban-reason-detail" rows={3} value={reasonDetail} maxLength={1000} showCount onChange={(e) => { setReasonDetail(e.target.value); setFormError(''); }} disabled={submitting} placeholder="纯文本说明事实与影响；不要填写无关敏感信息" /></div>
          <div><label className="form-label" htmlFor="ban-rule-basis">规则依据（1–500 字）</label><TextArea id="ban-rule-basis" rows={2} value={ruleBasis} maxLength={500} showCount onChange={(e) => { setRuleBasis(e.target.value); setFormError(''); }} disabled={submitting} /></div>
          <div><label className="form-label" htmlFor="ban-evidence">证据文本引用（可选，每行一条，最多 10 条，每条最多 500 字；不上传附件）</label><TextArea id="ban-evidence" rows={2} value={evidenceText} onChange={(e) => { setEvidenceText(e.target.value); setFormError(''); }} disabled={submitting} /></div>
          {formError && <Alert type="error" showIcon message={formError} />}
          <Space><Button danger type="primary" loading={submitting} disabled={submitting} onClick={requestBan}>{submitting ? '正在封禁并处理关联书目…' : '封禁账号'}</Button><Button onClick={() => setBanOpen(false)} disabled={submitting}>取消</Button></Space>
        </Space>
      </Modal>
    </Space>
  );
}
