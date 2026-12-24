import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  createAppeal,
  createListing,
  createReport,
  createSuperAdminContext,
  createStudent,
  credentialsFromEnv,
  forceRemoveListing,
  studentCall,
  type E2ECredentials,
  type StudentSession,
} from './support/real-api';

test.describe.configure({ mode: 'serial' });

let credentials: E2ECredentials;
let runId = '';
let adminFixture: APIRequestContext;
let reporter: StudentSession;
let seller: StudentSession;
let reportListingId = '';
let reportId = '';
let reportDetail = '';
let appealSeller: StudentSession;
let appealListingId = '';
let appealCaseId = '';
let firstAppealId = '';
let appealStatementOne = '';
let appealStatementTwo = '';

async function loginThroughUi(page: Page, username: string, password: string): Promise<void> {
  await page.goto('/admin/#/login');
  await page.getByLabel('管理员账号').fill(username);
  await page.getByLabel('密码').fill(password);
  await page.getByRole('button', { name: '登录运营后台' }).click();
  await expect(page).toHaveURL(/\/admin\/#\/verifications$/);
  await expect(page.getByRole('heading', { name: '认证审核' })).toBeVisible();
}

async function chooseAntOption(page: Page, label: string, optionText: string): Promise<void> {
  await page.getByLabel(label).click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
    .filter({ hasText: optionText })
    .first()
    .click();
}

test.beforeAll(async () => {
  credentials = credentialsFromEnv();
  runId = `${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 7)}`;
  adminFixture = await createSuperAdminContext(credentials.adminPassword);
  reporter = await createStudent('reporter', credentials.inviteCode, runId);
  seller = await createStudent('seller', credentials.inviteCode, runId);
  reportListingId = await createListing(seller.token, '举报处置主流程', runId);
  reportDetail = `E2E举报-${runId}：疑似诈骗说明 <script>window.__xss=1</script> https://example.invalid/path?a=1&b=2`;
  reportId = await createReport(reporter.token, reportListingId, reportDetail);

  appealSeller = await createStudent('appeal-seller', credentials.inviteCode, runId);
  appealListingId = await createListing(appealSeller.token, '申诉复核主流程', runId);
  const appealReportId = await createReport(
    reporter.token,
    appealListingId,
    `E2E申诉夹具举报-${runId}：用于真实处置后由卖家申诉。`,
  );
  const fixture = await forceRemoveListing(adminFixture, appealListingId, appealReportId);
  appealCaseId = fixture.caseId;
  appealStatementOne = `E2E申诉首轮-${runId}：陈述原文 <b>不渲染 HTML</b> https://example.invalid/appeal 请人工复核。`;
  appealStatementTwo = `E2E申诉补充-${runId}：已补充正版与课程依据，申请恢复在售。`;
  firstAppealId = await createAppeal(appealSeller.token, appealCaseId, appealStatementOne);
});

test.afterAll(async () => {
  if (adminFixture) {
    await adminFixture.dispose();
  }
});

test('登录、正式文案与真实 401 会话失效回到登录页', async ({ page }) => {
  await page.goto('/admin/#/login');
  await expect(page.getByText('仅限本校授权运营人员使用')).toBeVisible();
  await expect(page.getByText(/本地联调|联调演示|M1 连通性|M2 真实接口/)).toHaveCount(0);
  await page.getByLabel('管理员账号').fill('admin');
  await page.getByLabel('密码').fill('definitely-wrong-password');
  await page.getByRole('button', { name: '登录运营后台' }).click();
  await expect(page.getByText(/管理员账号或密码错误/)).toBeVisible();

  await page.getByLabel('密码').fill(credentials.adminPassword);
  await page.getByRole('button', { name: '登录运营后台' }).click();
  await expect(page).toHaveURL(/\/admin\/#\/verifications$/);
  await expect(page.getByRole('heading', { name: '认证审核' })).toBeVisible();
  const navigation = page.getByRole('menu');
  await expect(navigation.getByText('用户与准入', { exact: true })).toBeVisible();
  await expect(navigation.getByText('内容与交易', { exact: true })).toBeVisible();
  await expect(navigation.getByText('风险与治理', { exact: true })).toBeVisible();
  await expect(page.getByText(/M4B 本地联调|M2 运营管理|M4B 举报 · 处置/)).toHaveCount(0);

  await page.context().clearCookies();
  await page.getByRole('button', { name: '刷新列表' }).click();
  await expect(page).toHaveURL(/\/admin\/#\/login$/);
  await expect(page.getByText('登录状态已失效，请重新登录')).toBeVisible();
});

test('举报筛选、纯文本详情、二次确认取消/确认与真实强制下架归档', async ({ page }) => {
  await loginThroughUi(page, 'admin', credentials.adminPassword);
  await page.goto('/admin/#/reports');
  await expect(page.getByRole('heading', { name: '举报与处置' })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: `E2E举报-${runId}` });
  await expect(row).toBeVisible();

  await chooseAntOption(page, '举报状态筛选', '已处理');
  await expect(page).toHaveURL(/status=RESOLVED/);
  await expect(row).toHaveCount(0);
  await chooseAntOption(page, '举报状态筛选', '待处理');
  await expect(page).toHaveURL(/status=OPEN/);
  await expect(row).toBeVisible();

  await chooseAntOption(page, '扫描标记筛选', 'FLAGGED 优先复核');
  await expect(page).toHaveURL(/scanStatus=FLAGGED/);
  await expect(row).toHaveCount(0);
  await chooseAntOption(page, '扫描标记筛选', '全部扫描标记');
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: '查看并处理' }).click();
  await expect(page).toHaveURL(new RegExp(`id=${reportId}`));
  const detailDialog = page.getByRole('dialog', { name: '举报详情与处置' });
  await expect(detailDialog).toBeVisible();
  await expect(detailDialog.getByText(/E2E举报-/)).toBeVisible();
  await expect(detailDialog.locator('script')).toHaveCount(0);
  await expect(detailDialog.locator('a')).toHaveCount(0);

  await detailDialog.getByLabel(/书目处置/).click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
    .filter({ hasText: '强制下架书目' })
    .first()
    .click();
  await detailDialog.getByLabel(/处理结论说明/).fill('E2E 核实成立并强制下架归档');
  await detailDialog.getByLabel(/具体原因/).fill('E2E 具体原因：诈骗引导，强制下架整改。');
  await detailDialog.getByLabel(/规则依据/).fill('E2E 规则依据：禁止诈骗与违规引流。');
  await detailDialog.getByRole('button', { name: /确认强制下架并归档举报/ }).click();

  const confirmDialog = page.getByRole('dialog', { name: '确认强制下架书目？' });
  await expect(confirmDialog).toBeVisible();
  await confirmDialog.getByRole('button', { name: '再检查' }).click();
  await expect(confirmDialog).toHaveCount(0);
  const stillOpen = await adminFixture.get(`/api/v1/admin/reports?status=OPEN&limit=50`);
  const stillOpenBody = (await stillOpen.json()) as { data: { items: Array<{ id: string; status: string }> } };
  expect(stillOpenBody.data.items.find((item) => item.id === reportId)?.status).toBe('OPEN');

  await detailDialog.getByRole('button', { name: /确认强制下架并归档举报/ }).click();
  await page.getByRole('dialog', { name: '确认强制下架书目？' }).getByRole('button', { name: '确认执行' }).click();
  await expect(page.getByText(/举报已处理并归档/)).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(`id=${reportId}`));

  await expect
    .poll(async () => {
      const response = await adminFixture.get('/api/v1/admin/reports?status=RESOLVED&limit=50');
      const body = (await response.json()) as { data: { items: Array<{ id: string; status: string; target: { listing?: { status: string } } }> } };
      const item = body.data.items.find((entry) => entry.id === reportId);
      return `${item?.status ?? 'missing'}/${item?.target.listing?.status ?? 'missing'}`;
    })
    .toBe('RESOLVED/FORCE_DELISTED');
  const hidden = await studentCall(reporter.token, 'GET', `/listings/${reportListingId}`);
  expect([403, 404]).toContain(hidden.status);
});

test('申诉复核：运营驳回、卖家再申诉、超级管理员确认接受恢复在售', async ({ page }) => {
  await loginThroughUi(page, 'operator', credentials.operatorPassword);
  await page.goto('/admin/#/appeals');
  await expect(page.getByRole('heading', { name: '申诉复核' })).toBeVisible();
  const firstRow = page.getByRole('row').filter({ hasText: `E2E申诉首轮-${runId}` });
  await expect(firstRow).toBeVisible();
  await firstRow.getByRole('button', { name: '查看并复核' }).click();
  await expect(page).toHaveURL(new RegExp(`id=${firstAppealId}`));
  const detailDialog = page.getByRole('dialog', { name: '申诉与处置详情' });
  await expect(detailDialog).toBeVisible();
  await expect(detailDialog.getByText(/不渲染 HTML/)).toBeVisible();
  await expect(detailDialog.locator('b')).toHaveCount(0);
  await expect(detailDialog.locator('a')).toHaveCount(0);
  await expect(detailDialog.getByRole('button', { name: /接受申诉并恢复/ })).toHaveCount(0);
  await expect(detailDialog.getByText(/当前为运营人员：仅可驳回申诉/)).toBeVisible();

  await detailDialog.getByRole('button', { name: '驳回申诉并填写结果说明' }).click();
  const rejectDialog = page.getByRole('dialog', { name: '驳回申诉' });
  await expect(rejectDialog).toBeVisible();
  await rejectDialog.getByLabel(/驳回结果说明/).fill('E2E 运营复核：首轮材料不足，驳回并维持处置。');
  await rejectDialog.getByRole('button', { name: '确认驳回申诉' }).click();
  await expect(page.getByText(/申诉已驳回，处置继续生效/)).toBeVisible();
  await expect
    .poll(async () => {
      const response = await adminFixture.get('/api/v1/admin/appeals?status=REJECTED&limit=50');
      const body = (await response.json()) as { data: { items: Array<{ id: string; status: string }> } };
      return body.data.items.find((item) => item.id === firstAppealId)?.status;
    })
    .toBe('REJECTED');

  const secondAppealId = await createAppeal(appealSeller.token, appealCaseId, appealStatementTwo);
  await page.context().clearCookies();
  await page.goto('/admin/#/login');
  await loginThroughUi(page, 'admin', credentials.adminPassword);
  await page.goto('/admin/#/appeals');
  const secondRow = page.getByRole('row').filter({ hasText: `E2E申诉补充-${runId}` });
  await expect(secondRow).toBeVisible();
  await secondRow.getByRole('button', { name: '查看并复核' }).click();
  await expect(page).toHaveURL(new RegExp(`id=${secondAppealId}`));
  const superDetail = page.getByRole('dialog', { name: '申诉与处置详情' });
  await superDetail.getByRole('button', { name: /接受申诉并恢复/ }).click();
  const acceptDialog = page.getByRole('dialog', { name: '接受申诉并执行恢复（不可轻易撤销）' });
  await expect(acceptDialog).toBeVisible();
  await expect(acceptDialog.getByRole('radio', { name: /恢复在售/ })).toBeChecked();
  await acceptDialog.getByLabel(/复核结果说明/).fill('E2E 超级管理员复核：补充材料属实，误判纠正，恢复在售。');
  await acceptDialog.getByRole('button', { name: '确认接受并恢复在售' }).click();
  await expect(page.getByText(/申诉已接受并记录恢复结果/)).toBeVisible();

  await expect
    .poll(async () => {
      const response = await studentCall<{ data: { status: string; listing: { status: string }; latestAppeal: { id: string; status: string } | null } }>(
        appealSeller.token,
        'GET',
        `/me/enforcement-cases/${appealCaseId}`,
      );
      const caseData = response.data.data;
      return `${caseData.status}/${caseData.listing.status}/${caseData.latestAppeal?.id === secondAppealId ? caseData.latestAppeal.status : 'wrong-appeal'}`;
    })
    .toBe('REVOKED/ON_SALE/ACCEPTED');
  const restored = await studentCall(reporter.token, 'GET', `/listings/${appealListingId}`);
  expect(restored.status).toBe(200);
});

test('审计查询：真实目标筛选、requestId 留痕与刷新保留筛选', async ({ page }) => {
  await loginThroughUi(page, 'admin', credentials.adminPassword);
  await page.goto('/admin/#/audit');
  await expect(page.getByRole('heading', { name: '审计日志' })).toBeVisible();
  await chooseAntOption(page, '审计目标类型筛选', 'REPORT');
  await expect(page).toHaveURL(/targetType=REPORT/);
  const auditRow = page.getByRole('row').filter({ hasText: reportId }).filter({ hasText: 'REPORT_RESOLVED' });
  await expect(auditRow).toBeVisible();
  await expect(auditRow).toContainText('ADMIN');
  await expect(auditRow.locator('td').nth(4)).not.toBeEmpty();
  await expect(page.getByRole('button', { name: /编辑|删除/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /导出 CSV/ })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/targetType=REPORT/);
  await expect(page.getByRole('row').filter({ hasText: reportId }).filter({ hasText: 'REPORT_RESOLVED' })).toBeVisible();
});
