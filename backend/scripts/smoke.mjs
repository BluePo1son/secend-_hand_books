const baseUrl = (process.env.API_BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/+$/, '');
const demoInviteCode = process.env.SEED_INVITE_CODE ?? 'SHUXIANG-DEMO-2026';
const adminUsername = process.env.SEED_ADMIN_USERNAME ?? 'admin';
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Shuxiang-Admin-2026!';
const results = [];

function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  if (!condition) {
    throw new Error(`${name}${detail ? `: ${detail}` : ''}`);
  }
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
  return { status: response.status, body, response };
}

async function login(code) {
  return call('/api/v1/auth/wechat-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
}

try {
  const ready = await call('/health/ready');
  check('health.ready', ready.status === 200 && ready.body.data.database === 'up');

  const buyer = await login('demo-buyer');
  check(
    'student.demo-buyer.login',
    buyer.status === 200 &&
      buyer.body.data.user.campusVerificationStatus === 'VERIFIED' &&
      buyer.body.data.nextStep === 'home',
  );
  const auth = { Authorization: `Bearer ${buyer.body.data.token}` };

  const expectedCounts = { TEXTBOOK: 3, EXAM_PREP: 2, LITERATURE: 2, REFERENCE: 2 };
  for (const [category, expected] of Object.entries(expectedCounts)) {
    const page = await call(`/api/v1/listings?category=${category}&limit=20`, { headers: auth });
    check(
      `catalog.${category}`,
      page.status === 200 &&
        page.body.data.items.length >= expected &&
        page.body.data.items.every((item) => item.category === category && item.status === 'ON_SALE'),
    );
  }

  const reference = await call('/api/v1/listings?category=REFERENCE&limit=5', { headers: auth });
  const detail = await call(`/api/v1/listings/${reference.body.data.items[0].id}`, { headers: auth });
  check(
    'listing.detail',
    detail.status === 200 &&
      detail.body.data.seller.nickname === '林同学' &&
      detail.body.data.coverPlaceholder === 'cover_reference',
  );
  const locations = await call('/api/v1/locations', { headers: auth });
  check('locations.list', locations.status === 200 && locations.body.data.items.length >= 3);
  const booking = await call('/api/v1/config/booking', { headers: auth });
  check('booking.config', booking.status === 200 && booking.body.data.slotMinutes === 30);

  let fresh = await login('demo-new');
  if (fresh.body.data.user.campusVerificationStatus === 'VERIFIED') {
    // demo-new was already redeemed by an earlier smoke run; use a throwaway code to re-check the gate.
    fresh = await login(`smoke-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`);
  }
  const denied = await call('/api/v1/listings', {
    headers: { Authorization: `Bearer ${fresh.body.data.token}` },
  });
  check('unverified.gate', denied.status === 403 && denied.body.error.code === 'VERIFICATION_REQUIRED');
  const redeemed = await call('/api/v1/verification/invite-codes/redeem', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${fresh.body.data.token}`,
    },
    body: JSON.stringify({ code: demoInviteCode }),
  });
  check(
    'invite.redeem',
    (redeemed.status === 200 && redeemed.body.data.status === 'VERIFIED') ||
      (redeemed.status === 409 && redeemed.body.error.code === 'ALREADY_VERIFIED'),
    `status=${redeemed.status}`,
  );

  const admin = await call('/api/v1/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'shuxiang-admin' },
    body: JSON.stringify({ username: adminUsername, password: adminPassword }),
  });
  const setCookie = admin.response.headers.get('set-cookie');
  const cookie = setCookie?.split(';')[0];
  check(
    'admin.login',
    admin.status === 200 && admin.body.data.admin.role === 'SUPER_ADMIN' && Boolean(cookie),
  );
  const verifications = await call('/api/v1/admin/verifications?status=PENDING', {
    headers: { Cookie: cookie },
  });
  check('admin.verifications', verifications.status === 200 && Array.isArray(verifications.body.data.items));

  console.log(`M2 smoke PASS (${results.length} checks) against ${baseUrl}`);
  for (const item of results) {
    console.log(`  PASS ${item.name}`);
  }
} catch (error) {
  console.error(`M2 smoke FAIL against ${baseUrl}`);
  for (const item of results.filter((result) => result.ok)) {
    console.log(`  PASS ${item.name}`);
  }
  console.error(`  FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
