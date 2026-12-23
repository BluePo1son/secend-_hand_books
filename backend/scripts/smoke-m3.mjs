const baseUrl = (process.env.API_BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
const results = [];

function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  if (!condition) throw new Error(`${name}${detail ? `: ${detail}` : ''}`);
}

async function call(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  return { status: response.status, body };
}

async function login(code) {
  const response = await call('/api/v1/auth/wechat-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  check(`login.${code}`, response.status === 200 && response.body.data.token);
  return { Authorization: `Bearer ${response.body.data.token}` };
}

try {
  const ready = await call('/health/ready');
  check('health.ready', ready.status === 200 && ready.body.data.database === 'up');
  const buyer = await login('demo-buyer');
  const seller = await login('demo-seller');

  const search = await call(`/api/v1/search?q=${encodeURIComponent('线性代数')}&limit=20`, { headers: buyer });
  check(
    'search.title',
    search.status === 200 &&
      search.body.data.items.some((item) => item.title === '线性代数（第六版）') &&
      search.body.data.items.every((item) => item.status === 'ON_SALE'),
  );
  const authorOnly = await call(`/api/v1/search?q=${encodeURIComponent('同济大学数学系')}`, { headers: buyer });
  check('search.title-only', authorOnly.status === 200 && authorOnly.body.data.items.length === 0);
  const none = await call(`/api/v1/search?q=${encodeURIComponent('不存在的书名-smoke-m3')}`, { headers: buyer });
  check('search.empty', none.status === 200 && none.body.data.items.length === 0 && none.body.data.nextCursor === null);

  const buyerList = await call('/api/v1/conversations?limit=20', { headers: buyer });
  const conversation = buyerList.body.data?.items?.find((item) => item.listing.title === '高等数学（第七版）上册');
  check(
    'conversations.demo',
    buyerList.status === 200 && Boolean(conversation) && conversation.isDraft === false,
  );
  check('conversations.totalUnread', typeof buyerList.body.meta?.totalUnread === 'number');

  const entries = await call(`/api/v1/conversations/${conversation.id}/entries?limit=100`, { headers: buyer });
  check(
    'entries.seeded-text',
    entries.status === 200 &&
      entries.body.data.items.some((item) => item.body === '同学你好，这本书还在吗？') &&
      entries.body.data.items.some((item) => item.kind === 'TEXT'),
  );
  const firstPoll = await call(`/api/v1/conversations/${conversation.id}/entries?limit=1`, { headers: seller });
  check(
    'entries.incremental',
    firstPoll.status === 200 &&
      firstPoll.body.data.items.length === 1 &&
      firstPoll.body.data.nextAfterId === firstPoll.body.data.items[0].id &&
      typeof firstPoll.body.data.hasMore === 'boolean',
  );
  const sellerList = await call('/api/v1/conversations?limit=20', { headers: seller });
  const sellerView = sellerList.body.data?.items?.find((item) => item.id === conversation.id);
  check(
    'conversations.seller-view',
    sellerList.status === 200 && Boolean(sellerView) && sellerView.counterpart.nickname === '陈同学',
  );

  console.log(`M3 smoke PASS (${results.length} checks) against ${baseUrl}`);
  for (const item of results) console.log(`  PASS ${item.name}`);
} catch (error) {
  console.error(`M3 smoke FAIL against ${baseUrl}`);
  for (const item of results.filter((result) => result.ok)) console.log(`  PASS ${item.name}`);
  console.error(`  FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

