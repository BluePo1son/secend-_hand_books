import { useState } from 'react';
import { Alert, Button, Card, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import { adminApi } from '../services/api';
import type { GovReasonCode, GovRestorationStatus } from '../services/types';
import { useAuth } from '../state/AuthContext';
import { formatAdminError } from '../utils/errors';
import {
  GOV_REASON_OPTIONS, canBanUsers, getGovernanceUserTarget, govCaseTypeLabel,
  setGovernanceUserTarget, validateEnforcementFields, validateUserUuid, type GovernanceUserTarget,
} from '../utils/governance';
import { navigate } from '../router';

const { Paragraph, Text } = Typography;
const { TextArea } = Input;

export function EnforcementPage() {
  const { admin, handleSessionError } = useAuth();
  const role = admin!.role;
  const [target, setTarget] = useState<GovernanceUserTarget | null>(() => getGovernanceUserTarget());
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
    return <Card className="page-card forbidden-card"><h1 className="page-heading">403 · 无权限访问账号治理</h1><p className="page-description">封禁/解封仅 SUPER_ADMIN 可执行；本页不会发送任何治理请求。</p></Card>;
  }

  const chooseManual = () => {
    const checked = validateUserUuid(manualId);
    if (!checked.ok) { setManualError(checked.message); return; }
    const next: GovernanceUserTarget = { id: checked.value, source: '手动输入用户 UUID' };
    setGovernanceUserTarget(next); setTarget(next); setManualError(''); setFeedback(null); setLastResult(null);
  };

  const openBan = () => {
    setReasonCode('FRAUD'); setReasonDetail(''); setRuleBasis(''); setEvidenceText(''); setFormError(''); setBanOpen(true);
  };

  const submitBan = async () => {
    if (!target || submitting) return;
    const checked = validateUserUuid(target.id);
    if (!checked.ok) { setFormError(checked.message); return; }
    const fields = validateEnforcementFields({ reasonCode, reasonDetail, ruleBasis, evidenceText });
    if (!fields.ok) { setFormError(Object.values(fields.errors)[0] ?? '请完整填写处置字段'); return; }
    setSubmitting(true); setFormError(''); setFeedback(null);
    try {
      const result = await adminApi.banUser(checked.value, fields.value);
      const next = { ...target, id: result.user.id, nickname: result.user.nickname, status: result.user.status };
      setGovernanceUserTarget(next); setTarget(next);
      setBanOpen(false);
      setLastResult({ affectedListingIds: result.affectedListingIds, restoredListingIds: [], alreadyBanned: result.alreadyBanned, caseTypes: result.affectedCases.map((c) => govCaseTypeLabel(c.caseType)), restoration: null });
      setFeedback({ type: result.alreadyBanned ? 'warning' : 'success', text: result.alreadyBanned ? `账号 ${result.user.nickname} 已处于 BANNED，未重复执行封禁。` : `已封禁账号 ${result.user.nickname}；级联取消其书目生效预约/相关会话只读，不恢复或回售任何书目。` });
    } catch (error) {
      if (handleSessionError(error)) return;
      setFormError(formatAdminError(error, '封禁账号失败，请稍后重试'));
    } finally { setSubmitting(false); }
  };

  const confirmUnban = () => {
    if (!target || submitting) return;
    const checked = validateUserUuid(target.id);
    if (!checked.ok) { setFeedback({ type: 'error', text: checked.message }); return; }
    Modal.confirm({
      title: '确认解封该账号？',
      content: '解封只恢复账号 ACTIVE，不会自动恢复任何被处置书目或取消的预约；卖家仍需按申诉复核流程由运营恢复。确认解封？',
      okText: '确认解封', cancelText: '取消', okButtonProps: { danger: true },
      onOk: async () => {
        setSubmitting(true); setFeedback(null);
        try {
          const result = await adminApi.unbanUser(checked.value);
          const next = { ...target, id: result.user.id, nickname: result.user.nickname, status: result.user.status };
          setGovernanceUserTarget(next); setTarget(next);
          setLastResult({ affectedListingIds: [], restoredListingIds: result.restoredListingIds, alreadyActive: result.alreadyActive, caseTypes: [], restoration: null });
          setFeedback({ type: result.alreadyActive ? 'warning' : 'success', text: result.alreadyActive ? `账号 ${result.user.nickname} 已是 ACTIVE，未重复解封。` : `已解除 ${result.user.nickname} 的封禁；不会自动恢复已处置书目，恢复在售须走申诉复核。` });
        } catch (error) {
          if (handleSessionError(error)) return;
          setFeedback({ type: 'error', text: formatAdminError(error, '解封账号失败，请稍后重试') });
        } finally { setSubmitting(false); }
      },
    });
  };

  return (
    <Space direction="vertical" size="middle" className="page-stack">
      <Card className="page-card">
        <h1 className="page-heading">账号治理</h1>
        <p className="page-description">仅 SUPER_ADMIN 可封禁/解封。封禁必须填写原因类别、具体原因（1–1000 字）、规则依据（1–500 字）与可选文本引用；封禁会级联强制下架该账号在售/预约中的书目并取消生效预约，已移除记录永久保留。解封不自动恢复任何书目。</p>
        <Alert className="governance-contract-note" type="info" showIcon message="后端 M4B 合同未提供管理员用户搜索/查询接口，也不在封禁响应中返回 bannedAt。" description="因此本页不伪造用户查询或封禁时间：请从举报目标或申诉人摘要进入（带入公开摘要与当时状态），或粘贴已知用户 UUID；封禁时间请在审计日志按 USER 查看 USER_BANNED 操作时间。最终状态与幂等 alreadyBanned/alreadyActive 以服务端响应为准。" />
      </Card>
      {feedback && <Alert className="page-alert" type={feedback.type} showIcon message={feedback.text} closable onClose={() => setFeedback(null)} />}
      <Card className="page-card">
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Text strong>治理目标</Text>
          {!target ? <Alert type="warning" showIcon message="尚未选择用户。请从举报与处置（目标为 USER 或书目卖家）或申诉复核（申诉人）页进入，或在下方输入用户 UUID。" /> : (
            <div className="detail-block">
              <Space wrap><Tag color={target.status === 'BANNED' ? 'red' : target.status === 'ACTIVE' ? 'green' : 'default'}>{target.status ?? '状态未知（合同无用户查询）'}</Tag><Text strong>{target.nickname ?? '未提供昵称摘要'}</Text><Text type="secondary">来源：{target.source}</Text></Space>
              <Paragraph className="table-paragraph">用户 UUID：{target.id}</Paragraph>
              <Text type="secondary">当前状态来源：{target.status ? '进入本页时服务端摘要或最近治理响应' : '未知，操作结果由后端返回'}；封禁时间：合同未返回（请在审计日志核对 USER_BANNED createdAt）。解封后不自动恢复已处置书目。</Text>
              <Space wrap style={{ marginTop: 12 }}>
                <Button danger type="primary" onClick={openBan} disabled={submitting}>{target.status === 'BANNED' ? '再次封禁（服务端幂等校验）' : '封禁账号…'}</Button>
                <Button onClick={confirmUnban} loading={submitting} disabled={submitting || target.status === 'ACTIVE'}>解封账号…</Button>
                <Button onClick={() => navigate('/audit')}>查看审计日志</Button>
              </Space>
            </div>
          )}
          <div>
            <label className="form-label" htmlFor="governance-user-id">或输入用户 UUID（不提供搜索；状态未知，仅按服务端响应更新）</label>
            <Space wrap>
              <Input id="governance-user-id" style={{ width: 440, maxWidth: '100%' }} value={manualId} onChange={(e) => { setManualId(e.target.value); setManualError(''); }} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx（来自举报目标/申诉人/审计）" />
              <Button onClick={chooseManual}>使用该 UUID</Button>
            </Space>
            {manualError && <div className="governance-inline-error">{manualError}</div>}
          </div>
          {lastResult && (
            <Alert type="success" showIcon message="最近一次治理响应（服务端权威）" description={<Paragraph className="table-paragraph">{lastResult.alreadyBanned ? '账号已封禁，未重复处理。' : lastResult.alreadyActive ? '账号已激活，未重复处理。' : '治理请求已成功返回。'}{lastResult.affectedListingIds.length > 0 ? ` 受影响书目 ${lastResult.affectedListingIds.length} 本：${lastResult.affectedListingIds.join('、')}；生成处置：${lastResult.caseTypes.join('、') || '—'}。` : ''}{lastResult.restoredListingIds.length > 0 ? ` 自动恢复书目：${lastResult.restoredListingIds.join('、')}（合同约定解封不自动恢复；请核对后端）。` : ''} 解封不自动恢复已处置书目。</Paragraph>} />
          )}
        </Space>
      </Card>

      <Modal open={banOpen} title="封禁账号（仅 SUPER_ADMIN）" width={640} onCancel={() => { if (!submitting) setBanOpen(false); }} footer={null} destroyOnHidden>
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert type="warning" showIcon message={`将对用户 ${target?.nickname ?? ''}（${target?.id ?? ''}）执行封禁。封禁后其所有在售/预约中/已预定书目将强制下架、生效预约取消、会话只读；该操作留审计，解封需另行人工执行。`} />
          <div><label className="form-label" htmlFor="ban-reason-code">原因类别</label><Select id="ban-reason-code" style={{ width: '100%' }} value={reasonCode} onChange={(v) => { setReasonCode(v); setFormError(''); }} disabled={submitting} options={GOV_REASON_OPTIONS} /></div>
          <div><label className="form-label" htmlFor="ban-reason-detail">具体原因（1–1000 字）</label><TextArea id="ban-reason-detail" rows={3} value={reasonDetail} maxLength={1000} showCount onChange={(e) => { setReasonDetail(e.target.value); setFormError(''); }} disabled={submitting} placeholder="纯文本说明事实与影响；不要填写无关敏感信息" /></div>
          <div><label className="form-label" htmlFor="ban-rule-basis">规则依据（1–500 字）</label><TextArea id="ban-rule-basis" rows={2} value={ruleBasis} maxLength={500} showCount onChange={(e) => { setRuleBasis(e.target.value); setFormError(''); }} disabled={submitting} /></div>
          <div><label className="form-label" htmlFor="ban-evidence">证据文本引用（可选，每行一条，最多 10 条，每条最多 500 字；不上传附件）</label><TextArea id="ban-evidence" rows={2} value={evidenceText} onChange={(e) => { setEvidenceText(e.target.value); setFormError(''); }} disabled={submitting} /></div>
          {formError && <Alert type="error" showIcon message={formError} />}
          <Space><Button danger type="primary" loading={submitting} disabled={submitting} onClick={() => void submitBan()}>{submitting ? '正在封禁并处理关联书目…' : '确认封禁账号'}</Button><Button onClick={() => setBanOpen(false)} disabled={submitting}>取消</Button></Space>
        </Space>
      </Modal>
    </Space>
  );
}
