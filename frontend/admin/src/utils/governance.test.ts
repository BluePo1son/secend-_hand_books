import { afterEach, describe, expect, it } from 'vitest';
import {
  canBanUsers, canDecideAppeal, canPermanentlyRemove, getGovernanceUserTarget, metadataSummary, newIdempotencyKey,
  reportTargetSummary, setGovernanceUserTarget, validateDecisionForm, validateEnforcementFields, validateResolutionNote,
  validateUserUuid,
} from './governance';
import type { AdminReportItem } from '../services/types';

const fields = { reasonCode: 'FRAUD', reasonDetail: ' 具体原因 ', ruleBasis: ' 规则 ', evidenceText: '引用一\n\n引用二' };
afterEach(() => setGovernanceUserTarget(null));
describe('M4B admin governance pure rules', () => {
  it('enforces role matrix: OPERATOR may force-delist/reject only; SUPER may permanently remove/accept/ban', () => {
    expect(canPermanentlyRemove('OPERATOR')).toBe(false);
    expect(canPermanentlyRemove('SUPER_ADMIN')).toBe(true);
    expect(canDecideAppeal('OPERATOR', 'REJECTED')).toBe(true);
    expect(canDecideAppeal('OPERATOR', 'ACCEPTED')).toBe(false);
    expect(canDecideAppeal('SUPER_ADMIN', 'ACCEPTED')).toBe(true);
    expect(canBanUsers('OPERATOR')).toBe(false);
    expect(canBanUsers('SUPER_ADMIN')).toBe(true);
    expect(validateDecisionForm({ decision: 'ACCEPTED', decisionNote: '通过', restorationStatus: 'ON_SALE', role: 'OPERATOR' })).toMatchObject({ ok: false });
    expect(validateDecisionForm({ decision: 'ACCEPTED', decisionNote: '通过', restorationStatus: 'ON_SALE', role: 'SUPER_ADMIN' })).toMatchObject({ ok: true, value: { decision: 'ACCEPTED', restorationStatus: 'ON_SALE' } });
    expect(validateDecisionForm({ decision: 'ACCEPTED', decisionNote: '通过', role: 'SUPER_ADMIN' })).toMatchObject({ ok: false });
    expect(validateDecisionForm({ decision: 'REJECTED', decisionNote: '驳回说明', role: 'SUPER_ADMIN' })).toMatchObject({ ok: true, value: { decision: 'REJECTED', decisionNote: '驳回说明' } });
    expect(validateDecisionForm({ decision: 'ACCEPTED', decisionNote: '通过', restorationStatus: 'FORCE_DELISTED', role: 'SUPER_ADMIN' })).toMatchObject({ ok: true, value: { restorationStatus: 'FORCE_DELISTED' } });
  });
  it('validates text fields, notes, evidence references and UUIDs before requests', () => {
    expect(validateResolutionNote('  ')).toMatchObject({ ok: false });
    expect(validateResolutionNote(' 结论 ')).toEqual({ ok: true, value: '结论', message: '' });
    expect(validateResolutionNote('📚'.repeat(501))).toMatchObject({ ok: false });
    expect(validateEnforcementFields(fields)).toEqual({ ok: true, value: { reasonCode: 'FRAUD', reasonDetail: '具体原因', ruleBasis: '规则', evidenceRefs: ['引用一', '引用二'] } });
    expect(validateEnforcementFields({ ...fields, reasonCode: 'BAD' })).toMatchObject({ ok: false });
    expect(validateEnforcementFields({ ...fields, reasonDetail: ' ' })).toMatchObject({ ok: false });
    expect(validateEnforcementFields({ ...fields, ruleBasis: '规'.repeat(501) })).toMatchObject({ ok: false });
    expect(validateEnforcementFields({ ...fields, evidenceText: '一\n'.repeat(11) })).toMatchObject({ ok: false });
    expect(validateUserUuid(' 550E8400-E29B-41D4-A716-446655440000 ')).toMatchObject({ ok: true, value: '550e8400-e29b-41d4-a716-446655440000' });
    expect(validateUserUuid('not-a-uuid')).toMatchObject({ ok: false });
    expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });
  it('keeps user target memory-only for report/appeal navigation and serializes metadata/link text as plain strings', () => {
    setGovernanceUserTarget({ id: 'u1', nickname: '卖家', status: 'BANNED', source: '举报目标' });
    expect(getGovernanceUserTarget()).toEqual({ id: 'u1', nickname: '卖家', status: 'BANNED', source: '举报目标' });
    expect(metadataSummary({ url: 'https://example.invalid', html: '<script>x</script>' })).toContain('<script>x</script>');
    expect(typeof metadataSummary({ a: 1 })).toBe('string');
    const report = {
      targetType: 'MESSAGE', targetId: '42', target: { type: 'MESSAGE', id: '42', message: { id: '42', conversationId: 'c1', actorUserId: 'u1', kind: 'TEXT', body: '<img onerror=x> https://example.invalid', createdAt: '2026-12-23T06:00:00.000Z' } },
    } as unknown as AdminReportItem;
    expect(reportTargetSummary(report)).toContain('消息 #42');
  });
});
