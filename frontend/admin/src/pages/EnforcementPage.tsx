import { useState } from 'react';
import { Alert, Button, Card, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import { navigate, readNavigationState, type GovernanceTargetState, type RouteQuery } from '../router';
import { adminApi } from '../services/api';
import type { EnforcementFieldsInput, GovReasonCode, GovRestorationStatus } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import {
  GOV_REASON_OPTIONS, canBanUsers, govCaseTypeLabel, validateEnforcementFields, validateUserUuid,
  type GovernanceUserTarget,
} from '../utils/governance';
import { parseEnumParam, parseUuidParam } from '../utils/query';

const { Paragraph, Text } = Typography;
const { TextArea } = Input;
const SOURCE_CODES = ['report-user', 'report-seller', 'appeal', 'manual'] as const;
type SourceCode = (typeof SOURCE_CODES)[number];
const SOURCE_LABELS: Record<SourceCode, string> = {
  'report-user': '举报目标用户',
  'report-seller': '举报书目卖家',
  appeal: '申诉人',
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

  if (!canBanUsers(role)) {
    return <Card className="page-card forbidden-card"><h1 className="page-heading">403 · 无权限访问账号治理</h1><p className="page-description">封禁/解封仅超级管理员可执行；本页不会发送任何治理请求。</p></Card>;
  }

  const snapshotMatches = Boolean(targetId && snapshot && snapshot.id.toLowerCase() === targetId);
  const target: GovernanceUserTarget | null = !targetId
    ? null
    : resultTarget?.id.toLowerCase() === targetId
      ? resultTarget
      : snapshotMatches && snapshot
        ? { ...snapshot, source: snapshot.source || SOURCE_LABELS[sourceCode] }
        : { id: targetId, source: SOURCE_LABELS[sourceCode] };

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
        <Alert className="governance-contract-note" type="info" showIcon message="当前版本暂不支持按昵称检索用户" description="请从举报与处置或申诉复核页进入并带入目标摘要，或在下方输入已知用户 UUID。刷新或分享链接时只保留目标 UUID，不保留摘要中的昵称与状态；账号最新状态与操作结果以服务端响应为准，封禁时间可在审计日志的 USER_BANNED 记录中核对。" />
      </Card>
      {feedback && <Alert className="page-alert" type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} />}
      <Card className="page-card">
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Text strong>治理目标</Text>
          {!target ? <Alert type="warning" showIcon message="尚未选择用户。请从举报与处置（目标为 USER 或书目卖家）或申诉复核（申诉人）页进入，或在下方输入用户 UUID。" /> : (
            <div className="detail-block">
              <Space wrap><Tag color={target.status === 'BANNED' ? 'red' : target.status === 'ACTIVE' ? 'green' : 'default'}>{target.status ?? '状态待确认'}</Tag><Text strong>{target.nickname ?? '未提供昵称摘要'}</Text><Text type="secondary">来源：{target.source}</Text></Space>
              <Paragraph className="table-paragraph">用户 UUID：{target.id}</Paragraph>
              <Text type="secondary">当前状态来源：{target.status ? '进入本页时的服务端摘要或最近治理响应' : '当前链接未包含账号状态，请以操作后的服务端响应或审计日志为准'}；封禁时间可核对审计日志的 USER_BANNED createdAt。解封后不自动恢复已处置书目。</Text>
              <Space wrap style={{ marginTop: 12 }}>
                <Button danger type="primary" onClick={openBan} disabled={submitting}>{target.status === 'BANNED' ? '再次封禁（服务端幂等校验）' : '封禁账号…'}</Button>
                <Button onClick={confirmUnban} loading={submitting} disabled={submitting || target.status === 'ACTIVE'}>解封账号…</Button>
                <Button onClick={() => navigate('/audit')}>查看审计日志</Button>
              </Space>
            </div>
          )}
          <div>
            <label className="form-label" htmlFor="governance-user-id">输入已知用户 UUID（当前不支持搜索；状态以服务端响应为准）</label>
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
