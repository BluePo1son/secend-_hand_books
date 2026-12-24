import type { AdminAppealItem, AdminReportItem, AuditLogItem } from '../services/types';

export const REPORT_ID = '11111111-1111-4111-8111-111111111111';
export const APPEAL_ID = '22222222-2222-4222-8222-222222222222';
export const LISTING_ID = '33333333-3333-4333-8333-333333333333';
export const SELLER_ID = '44444444-4444-4444-8444-444444444444';
export const REPORTER_ID = '55555555-5555-4555-8555-555555555555';

export const openReport: AdminReportItem = {
  id: REPORT_ID,
  targetType: 'LISTING',
  targetId: LISTING_ID,
  reasonCode: 'FRAUD',
  detail: '举报说明含 <script>alert(1)</script> 与 https://example.invalid，不得执行或变为链接。',
  status: 'OPEN',
  scanStatus: 'FLAGGED',
  resolutionNote: null,
  createdAt: '2026-12-24T01:00:00.000Z',
  handledAt: null,
  reporter: { id: REPORTER_ID, nickname: '举报同学' },
  handledByAdminId: null,
  target: {
    type: 'LISTING',
    id: LISTING_ID,
    listing: { id: LISTING_ID, title: '高等数学（第七版）上册', status: 'ON_SALE', sellerId: SELLER_ID },
  },
  needsPriorityReview: true,
};

export const submittedAppeal: AdminAppealItem = {
  id: APPEAL_ID,
  caseId: '66666666-6666-4666-8666-666666666666',
  appellantUserId: SELLER_ID,
  statement: '申诉陈述原文，<b>不渲染 HTML</b>。',
  evidenceRefs: ['文本证据引用 https://example.invalid'],
  status: 'SUBMITTED',
  scanStatus: 'FLAGGED',
  decisionNote: null,
  resultingStatus: null,
  createdAt: '2026-12-24T02:00:00.000Z',
  decidedAt: null,
  appellant: { id: SELLER_ID, nickname: '卖书同学', status: 'ACTIVE' },
  needsPriorityReview: true,
  case: {
    id: '66666666-6666-4666-8666-666666666666',
    listingId: LISTING_ID,
    caseType: 'PERMANENT_REMOVE',
    status: 'ACTIVE',
    reasonCode: 'PROHIBITED_BOOK',
    reasonDetail: '具体处置原因',
    ruleBasis: '规则依据',
    evidenceRefs: ['文本证据'],
    previousListingStatus: 'ON_SALE',
    createdByAdminId: '77777777-7777-4777-8777-777777777777',
    createdAt: '2026-12-24T01:30:00.000Z',
    revokedAt: null,
    restorationStatus: null,
  },
  listing: {
    id: LISTING_ID,
    title: '高等数学（第七版）上册',
    status: 'REMOVED',
    priceCents: 2800,
    coverPlaceholder: 'cover_textbook',
  },
};

export const auditLogs: AuditLogItem[] = [
  {
    id: '102',
    actorType: 'ADMIN',
    actorId: '77777777-7777-4777-8777-777777777777',
    action: 'REPORT_RESOLVED',
    targetType: 'REPORT',
    targetId: REPORT_ID,
    metadata: { note: '<script>x</script> https://example.invalid' },
    requestId: 'req-audit-102',
    createdAt: '2026-12-24T03:00:00.000Z',
  },
  {
    id: '101',
    actorType: 'ADMIN',
    actorId: '77777777-7777-4777-8777-777777777777',
    action: 'REPORT_DISMISSED',
    targetType: 'REPORT',
    targetId: LISTING_ID,
    metadata: { caseId: '88888888-8888-4888-8888-888888888888' },
    requestId: 'req-audit-101',
    createdAt: '2026-12-24T02:30:00.000Z',
  },
];
