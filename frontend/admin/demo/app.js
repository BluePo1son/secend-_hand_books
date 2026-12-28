import {
  CATEGORIES,
  CONDITIONS,
  categoryHint,
  categoryLabel,
  conditionLabel,
  discountText,
  escapeHtml,
  formatPrice,
  imageUrlFor,
  parsePriceToCents,
  validateListingInput,
} from './core.js';

const API_BASE = '/api/v1';
const TOKEN_KEY = 'shuxiang.demo.token';
const app = document.getElementById('app');
const toastEl = document.getElementById('toast');

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const state = {
  token: readToken(),
  me: null,
  route: null,
  renderSeq: 0,
  totalUnread: 0,
  publish: null,
  publishImageSeq: 0,
};

let toastTimer = null;
let objectUrls = new Set();

function readToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveToken(token) {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* storage unavailable */
  }
}

function removeToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
}

function clearSession() {
  state.token = '';
  state.me = null;
  state.totalUnread = 0;
  removeToken();
}

function toast(message, duration = 2200) {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), duration);
}

function firstChar(value) {
  return Array.from(String(value || '书').trim())[0] || '书';
}

function formatTime(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const beijing = new Date(ms + 8 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(beijing.getUTCMonth() + 1)}-${pad(beijing.getUTCDate())} ${pad(
    beijing.getUTCHours(),
  )}:${pad(beijing.getUTCMinutes())}`;
}

function uuid() {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex
    .slice(6, 8)
    .join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10).join('')}`;
}

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const segments = pathPart.split('/').filter(Boolean);
  const query = new URLSearchParams(queryPart);
  if (segments.length === 0) {
    return { page: state.token ? 'home' : 'login', params: [], query };
  }
  return { page: segments[0], params: segments.slice(1), query };
}

function navigate(path) {
  const target = `#${path}`;
  if (location.hash === target) {
    renderRoute();
  } else {
    location.hash = path;
  }
}

async function apiEnvelope(path, options = {}) {
  const { method = 'GET', body, auth = true, headers = {} } = options;
  const requestHeaders = { Accept: 'application/json', ...headers };
  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (auth && state.token) {
    requestHeaders.Authorization = `Bearer ${state.token}`;
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers: requestHeaders,
      ...(payload !== undefined ? { body: payload } : {}),
    });
  } catch {
    throw new ApiError('无法连接服务器，请检查网络后重试', 0, 'NETWORK_ERROR');
  }

  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }

  if (response.ok) {
    return { data: json?.data ?? json, meta: json?.meta ?? null };
  }

  const code = json?.error?.code || `HTTP_${response.status}`;
  const message = json?.error?.message || `请求失败（HTTP ${response.status}）`;
  if (
    response.status === 401 &&
    (code === 'AUTH_INVALID_SESSION' || code === 'AUTH_REQUIRED')
  ) {
    clearSession();
    if (parseRoute().page !== 'login') {
      navigate('/login');
    }
  }
  throw new ApiError(message, response.status, code);
}

async function api(path, options) {
  return (await apiEnvelope(path, options)).data;
}

async function uploadListingImage(file) {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await apiEnvelope('/listings/images', { method: 'POST', body: formData });
  if (!data || typeof data.imageKey !== 'string' || !data.imageKey) {
    throw new ApiError('图片上传失败，请重试', 200, 'UPLOAD_FAILED');
  }
  return data;
}

/* ---------- App shell components ---------- */

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.5 12 3.8l8.5 6.7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M9.8 20v-5.6h4.4V20"/></svg>',
  publish:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/></svg>',
  messages:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h16v11H9l-4.5 3.2v-3.2H4z"/></svg>',
  profile:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.2" r="3.8"/><path d="M4.5 20c1.2-3.7 4-5.4 7.5-5.4s6.3 1.7 7.5 5.4"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 5-7 7 7 7"/></svg>',
  search:
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.2 4.2"/></svg>',
};

function bootScreen(copy = '正在翻开书页…') {
  return `<div class="boot-screen"><div class="boot-mark">书巷</div><div class="boot-copy">${escapeHtml(copy)}</div></div>`;
}

function navBar(title, backHref = '') {
  const back = backHref
    ? `<a class="nav-back" href="${escapeHtml(backHref)}" aria-label="返回">${ICONS.back}</a>`
    : '<span class="nav-spacer"></span>';
  return `<div class="nav-bar">${back}<div class="nav-title">${escapeHtml(title)}</div><span class="nav-spacer"></span></div>`;
}

function tabbar(active) {
  const unread = state.totalUnread;
  const badge =
    unread > 0 ? `<span class="tab-badge">${unread > 99 ? '99+' : unread}</span>` : '';
  const item = (key, href, label, extra = '') => `
    <a class="tab-item ${active === key ? 'is-active' : ''}" data-tab="${key}" href="${href}">
      ${ICONS[key]}${extra}<span>${label}</span>
    </a>`;
  return `<nav class="tabbar" aria-label="主导航">
    ${item('home', '#/home', '首页')}
    ${item('publish', '#/publish', '发布')}
    ${item('messages', '#/messages', '消息', badge)}
    ${item('profile', '#/profile', '我的')}
  </nav>`;
}

function updateMessagesBadge() {
  const tab = document.querySelector('.tab-item[data-tab="messages"]');
  if (!tab) return;
  tab.querySelector('.tab-badge')?.remove();
  if (state.totalUnread > 0) {
    const badge = document.createElement('span');
    badge.className = 'tab-badge';
    badge.textContent = state.totalUnread > 99 ? '99+' : String(state.totalUnread);
    tab.appendChild(badge);
  }
}

function setShell(contentHtml, activeTab = null) {
  app.innerHTML = `<div class="screen">${contentHtml}</div>${activeTab ? tabbar(activeTab) : ''}`;
}

function stateCard(symbol, title, copy, actionLabel = '', actionId = '') {
  return `<div class="state-card fade-in">
    <div class="state-symbol">${escapeHtml(symbol)}</div>
    <div class="state-title">${escapeHtml(title)}</div>
    <div class="state-copy">${escapeHtml(copy)}</div>
    ${actionLabel ? `<button class="btn btn-primary" type="button" id="${actionId}">${escapeHtml(actionLabel)}</button>` : ''}
  </div>`;
}

/* ---------- Login ---------- */

function renderLogin(seq) {
  setShell(`
    <div class="login-screen">
      <div class="login-hero">
        <div class="brand-row">
          <div class="brand-word">书巷</div>
          <div class="seal"><span>藏</span><span>书</span></div>
        </div>
        <div class="login-tagline">本校学生的二手书流转</div>
        <div class="login-slogan">让闲置的旧书，<br />在校园里<em>再次被翻开</em>。</div>
      </div>
      <div class="login-sheet">
        <h1 class="sheet-title">学号登录</h1>
        <p class="sheet-sub">这是学生端 H5 演示版，使用演示学号即可体验完整流程。</p>
        <div class="login-error" id="login-error"></div>
        <form id="login-form" novalidate>
          <label class="field">
            <span class="field-label">学号</span>
            <input class="input" id="login-student-id" name="studentId" inputmode="numeric" autocomplete="username" maxlength="20" placeholder="请输入学号，如 20230001" />
          </label>
          <label class="field">
            <span class="field-label">密码</span>
            <input class="input" id="login-password" name="password" type="password" autocomplete="current-password" placeholder="请输入密码" />
          </label>
          <button class="btn btn-primary" id="login-submit" type="submit">进入书巷</button>
        </form>
        <div class="login-links">
          <a href="#/register">还没有账号？注册</a>
          <a href="#/forgot-password">忘记密码？</a>
        </div>
        <div class="demo-accounts">
          <p class="demo-accounts-title">演示账号 · 点击填入</p>
          <div class="demo-chip-row">
            <button class="demo-chip" type="button" data-demo-student="20230001">林同学 · 20230001</button>
            <button class="demo-chip" type="button" data-demo-student="20230002">陈同学 · 20230002</button>
          </div>
          <p class="demo-hint">两个演示账号密码相同：<strong>lylxstudent2026</strong><br />仅用于演示环境，正式使用前请修改密码。</p>
        </div>
      </div>
    </div>
  `);

  const form = document.getElementById('login-form');
  const studentIdInput = document.getElementById('login-student-id');
  const passwordInput = document.getElementById('login-password');
  const errorBox = document.getElementById('login-error');
  const button = document.getElementById('login-submit');
  const showError = (message) => {
    errorBox.textContent = message;
    errorBox.classList.add('show');
  };
  document.querySelectorAll('[data-demo-student]').forEach((chip) => {
    chip.addEventListener('click', () => {
      studentIdInput.value = chip.dataset.demoStudent;
      passwordInput.value = 'lylxstudent2026';
      errorBox.classList.remove('show');
      button.focus();
    });
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const studentId = studentIdInput.value.trim();
    const password = passwordInput.value;
    if (!studentId || !password) {
      showError('请输入学号和密码');
      return;
    }
    button.disabled = true;
    button.textContent = '正在登录…';
    errorBox.classList.remove('show');
    try {
      const result = await api('/auth/login', {
        method: 'POST',
        auth: false,
        body: { studentId, password },
      });
      state.token = result.token;
      state.me = result.user;
      state.totalUnread = 0;
      saveToken(result.token);
      if (seq !== state.renderSeq) return;
      navigate('/home');
    } catch (error) {
      showError(error.message || '登录失败，请稍后重试');
      button.disabled = false;
      button.textContent = '进入书巷';
    }
  });
}

/* ---------- Home ---------- */

function categoryTabs(activeCategory) {
  const all = [{ key: 'ALL', label: '全部' }, ...CATEGORIES];
  return all
    .map((item) => {
      const href =
        item.key === 'ALL' ? '#/home' : `#/home?category=${encodeURIComponent(item.key)}`;
      return `<a class="category-tab ${activeCategory === item.key ? 'is-active' : ''}" href="${href}">${escapeHtml(item.label)}</a>`;
    })
    .join('');
}

function homeSkeleton() {
  return `<div class="skeleton-grid" aria-label="正在加载书目">
    ${Array.from({ length: 4 })
      .map(
        () => `<div class="skeleton-card">
          <div class="skeleton-cover shimmer"></div>
          <div class="skeleton-line short shimmer"></div>
          <div class="skeleton-line shimmer"></div>
          <div class="skeleton-line tiny shimmer"></div>
        </div>`,
      )
      .join('')}
  </div>`;
}

function bookCard(item) {
  const cover = imageUrlFor(
    item.coverImageKey ||
      (Array.isArray(item.imageKeys) && item.imageKeys.length ? item.imageKeys[0] : ''),
  );
  const cat = item.category || '';
  const catLabel = categoryLabel(cat);
  const discount = discountText(item.priceCents, item.originalPriceCents);
  const below = item.priceCents < item.originalPriceCents;
  const sellerName = item.seller?.nickname || '同学';
  return `<a class="book-card fade-in" href="#/detail/${encodeURIComponent(item.id)}">
    <div class="book-cover" data-category="${escapeHtml(cat)}">
      <div class="cover-fallback"><small>${escapeHtml(catLabel)}</small><strong>${escapeHtml(item.title)}</strong></div>
      ${cover ? `<img src="${escapeHtml(cover)}" alt="${escapeHtml(item.title)}" loading="lazy" />` : ''}
      ${discount ? `<span class="discount-badge">${escapeHtml(discount)}</span>` : ''}
    </div>
    <div class="book-info">
      <div class="chip-row">
        <span class="chip chip-condition">${escapeHtml(conditionLabel(item.conditionLevel))}</span>
        <span class="chip chip-category">${escapeHtml(catLabel)}</span>
      </div>
      <h3 class="book-title">${escapeHtml(item.title)}</h3>
      <div class="price-row">
        <span class="price-main">${formatPrice(item.priceCents)}</span>
        ${below ? `<span class="price-original">${formatPrice(item.originalPriceCents)}</span>` : ''}
      </div>
      <div class="seller-row">
        <span class="avatar-initial">${escapeHtml(firstChar(sellerName))}</span>
        <span>${escapeHtml(sellerName)}</span>
        ${item.seller?.verified ? '<span class="verified">本校已认证</span>' : ''}
      </div>
    </div>
  </a>`;
}

function renderHome(seq, route) {
  const rawCategory = route.query.get('category') || 'ALL';
  const category = CATEGORIES.some((item) => item.key === rawCategory) ? rawCategory : 'ALL';
  const keyword = (route.query.get('q') || '').trim();
  const title = keyword
    ? `搜索「${keyword}」`
    : category === 'ALL'
      ? '全部在售'
      : `${categoryLabel(category)} · 在售`;
  const hint = keyword
    ? '在书名中查找想要的书'
    : category === 'ALL'
      ? '看看同学们正在流转的旧书'
      : categoryHint(category);

  setShell(
    `
    <header class="masthead">
      <div class="masthead-top">
        <div>
          <div class="masthead-brand">
            <div class="masthead-word">书巷</div>
            <div class="seal"><span>藏</span><span>书</span></div>
          </div>
          <div class="masthead-tagline">本校学生的二手书流转</div>
        </div>
        <div class="book-fan" aria-hidden="true">
          <div class="fan-book fan-left">数</div>
          <div class="fan-book fan-mid">文</div>
          <div class="fan-book fan-right">英</div>
        </div>
      </div>
      <form class="search-form" id="home-search-form" role="search">
        <span class="search-icon">${ICONS.search}</span>
        <input class="search-input" id="home-search-input" name="q" value="${escapeHtml(keyword)}" placeholder="搜索书名，如：高等数学" autocomplete="off" />
        <button class="search-submit" type="submit">搜索</button>
      </form>
      <div class="trust-row">
        <span class="trust-label">书巷约定</span>
        <span class="trust-chip"><span class="trust-dot"></span>学号认证</span>
        <span class="trust-chip"><span class="trust-dot"></span>卖家实拍</span>
        <span class="trust-chip"><span class="trust-dot"></span>校内面交</span>
      </div>
    </header>
    <nav class="category-bar" aria-label="书籍分类">${categoryTabs(category)}</nav>
    <div class="home-body">
      <div class="section-heading">
        <h2 class="section-title">${escapeHtml(title)}</h2>
        <span class="section-count" id="home-count"></span>
      </div>
      <p class="section-hint" id="home-hint">${escapeHtml(hint)}</p>
      <div id="home-content">${homeSkeleton()}</div>
    </div>
  `,
    'home',
  );

  const searchForm = document.getElementById('home-search-form');
  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = document.getElementById('home-search-input');
    const query = input.value.trim();
    navigate(query ? `/home?q=${encodeURIComponent(query)}` : '/home');
  });

  (async () => {
    try {
      const data = keyword
        ? await api(`/search?q=${encodeURIComponent(keyword)}&limit=30`)
        : await api(
            `/listings?limit=30${category === 'ALL' ? '' : `&category=${encodeURIComponent(category)}`}`,
          );
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const countEl = document.getElementById('home-count');
      if (countEl) countEl.textContent = `${items.length} 本在售`;
      const content = document.getElementById('home-content');
      if (!content) return;
      if (items.length === 0) {
        content.innerHTML = stateCard(
          '书',
          keyword ? '没有找到相关旧书' : '这里还没有在售的书',
          keyword ? '换个关键词试试，或者去全部书目里逛逛。' : '可以把闲置的旧书发布到这里。',
          keyword ? '查看全部书目' : '去发布',
          keyword ? 'home-reset-search' : 'home-go-publish',
        );
        content.querySelector('button')?.addEventListener('click', () => {
          navigate(keyword ? '/home' : '/publish');
        });
      } else {
        content.innerHTML = `<div class="book-grid">${items.map(bookCard).join('')}</div>
          <div class="home-cta">
            <div><strong>书架上有闲置？</strong><p>发布到书巷，让它遇见下一位同学</p></div>
            <a href="#/publish">去发布</a>
          </div>`;
      }
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const content = document.getElementById('home-content');
      if (!content) return;
      content.innerHTML = stateCard(
        '!',
        '书目没有加载成功',
        error.message || '请稍后重试',
        '重新加载',
        'home-retry',
      );
      content.querySelector('button')?.addEventListener('click', () => renderRoute());
    }
  })();

  if (state.totalUnread === 0) {
    apiEnvelope('/conversations?limit=1')
      .then(({ meta }) => {
        if (seq === state.renderSeq) {
          state.totalUnread = Number(meta?.totalUnread) || 0;
          updateMessagesBadge();
        }
      })
      .catch(() => {});
  }
}

/* ---------- Detail ---------- */

function renderDetail(seq, id) {
  if (!id) {
    navigate('/home');
    return;
  }
  setShell(`${navBar('书目详情', '#/home')}<div id="detail-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const item = await api(`/listings/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('detail-content');
      if (!box) return;
      const rawImages =
        Array.isArray(item.imageKeys) && item.imageKeys.length
          ? item.imageKeys
          : [item.coverImageKey];
      const images = rawImages.map(imageUrlFor).filter(Boolean);
      const sellerName = item.seller?.nickname || '同学';
      const discount = discountText(item.priceCents, item.originalPriceCents);
      const below = item.priceCents < item.originalPriceCents;
      const isMine = state.me?.id && item.seller?.id === state.me.id;
      const statusChip =
        item.status && item.status !== 'ON_SALE'
          ? `<span class="chip chip-category">${escapeHtml(statusLabel(item.status))}</span>`
          : '';
      const slides = images.length
        ? images
            .map(
              (src) =>
                `<div class="gallery-slide"><div class="cover-fallback"><small>${escapeHtml(categoryLabel(item.category))}</small><strong>${escapeHtml(item.title)}</strong></div><img class="gallery-img" src="${escapeHtml(src)}" alt="${escapeHtml(item.title)}" /></div>`,
            )
            .join('')
        : `<div class="gallery-slide"><div class="cover-fallback"><small>${escapeHtml(categoryLabel(item.category))}</small><strong>${escapeHtml(item.title)}</strong></div></div>`;
      box.innerHTML = `
        <div class="detail-gallery fade-in">
          <div class="gallery-track">${slides}</div>
          <div class="detail-gallery-note">${images.length > 1 ? `卖家实拍 · ${images.length} 张 · 左右滑动查看` : '卖家实拍 · 所见即所得'}</div>
        </div>
        <div class="detail-body">
          <div class="chip-row">
            <span class="chip chip-category">${escapeHtml(categoryLabel(item.category))}</span>
            <span class="chip chip-condition">${escapeHtml(conditionLabel(item.conditionLevel))}</span>
            ${statusChip}
          </div>
          <h1 class="detail-title">${escapeHtml(item.title)}</h1>
          <div class="detail-price-row">
            <span class="detail-price">${formatPrice(item.priceCents)}</span>
            ${below ? `<span class="detail-original">原价 ${formatPrice(item.originalPriceCents)}</span>` : ''}
            ${discount ? `<span class="detail-discount">${escapeHtml(discount)}</span>` : ''}
          </div>
          <div class="detail-card">
            <h2 class="detail-card-title">书况说明</h2>
            <p class="detail-note">${escapeHtml(item.conditionNote || '卖家没有填写书况说明。')}</p>
          </div>
          <div class="detail-card">
            <h2 class="detail-card-title">卖家信息</h2>
            <div class="seller-card">
              <div class="seller-avatar">${escapeHtml(firstChar(sellerName))}</div>
              <div class="seller-meta">
                <strong>${escapeHtml(sellerName)}</strong>
                <span>${item.seller?.verified ? '本校已认证' : '校内同学'} · 已完成 ${Number(item.seller?.completedDeals) || 0} 次交易</span>
              </div>
              ${item.seller?.verified ? '<span class="verified">已认证</span>' : ''}
            </div>
          </div>
          <div class="safety-tip">
            <span>提示</span>
            <span>建议选择校内公共场所当面交易，验货后再付款；不要脱离平台私下转账。</span>
          </div>
        </div>
        <div class="detail-actions">
          <a class="btn btn-ghost" href="#/home">继续逛逛</a>
          ${
            isMine
              ? item.status === 'ON_SALE' || item.status === 'DELISTED'
                ? `<a class="btn btn-primary" href="#/edit/${encodeURIComponent(item.id)}">编辑旧书</a><a class="btn btn-ghost" href="#/my-listings">管理发布</a>`
                : `<a class="btn btn-primary" href="#/enforcement">处置与申诉</a><a class="btn btn-ghost" href="#/my-listings">管理发布</a>`
              : item.status === 'ON_SALE'
                ? `<a class="btn btn-primary" href="#/booking/${encodeURIComponent(item.id)}">预约自提</a><button class="btn btn-ghost" type="button" id="contact-seller">联系卖家</button>`
                : '<button class="btn btn-primary" type="button" id="contact-seller">联系卖家</button>'
          }
        </div>
        ${
          isMine
            ? ''
            : `<div class="detail-extra-links"><a href="#/report?type=LISTING&id=${encodeURIComponent(item.id)}">举报此书目</a></div>`
        }
      `;
      document.getElementById('contact-seller')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = '正在打开对话…';
        try {
          const conversation = await api(
            `/listings/${encodeURIComponent(item.id)}/conversations`,
            { method: 'POST' },
          );
          navigate(`/chat/${encodeURIComponent(conversation.id)}`);
        } catch (error) {
          toast(error.message || '暂时无法联系卖家');
          button.disabled = false;
          button.textContent = '联系卖家';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('detail-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '书目详情加载失败', error.message || '请稍后重试', '返回首页', 'detail-back')}</div>`;
      document.getElementById('detail-back')?.addEventListener('click', () => navigate('/home'));
    }
  })();
}

const STATUS_LABELS = {
  ON_SALE: '在售',
  RESERVATION_PENDING: '预约中',
  RESERVED: '已预订',
  SOLD: '已售出',
  DELISTED: '已下架',
  FORCE_DELISTED: '已强制下架',
  REMOVED: '已移除',
};

function statusLabel(status) {
  return STATUS_LABELS[status] || status || '';
}

/* ---------- Publish ---------- */

function clearObjectUrls() {
  for (const url of objectUrls) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  }
  objectUrls = new Set();
}

function renderPublish(seq) {
  clearObjectUrls();
  state.publish = { images: [], idemKey: null };
  const publishState = state.publish;
  const categoryOptions = CATEGORIES.map(
    (item) => `<option value="${escapeHtml(item.key)}">${escapeHtml(item.label)}</option>`,
  ).join('');
  const conditionOptions = CONDITIONS.map(
    (item) => `<option value="${escapeHtml(item.key)}">${escapeHtml(item.label)}</option>`,
  ).join('');

  setShell(
    `
    ${navBar('发布旧书')}
    <div class="page-body">
      <p class="page-lead">把闲置的旧书拍照发布到书巷，让它遇见下一位同学。请尽量填写真实信息。</p>
      <form id="publish-form" novalidate>
        <div class="form-banner-error" id="pub-banner"></div>
        <div class="form-card">
          <label class="field">
            <span class="field-label">书籍分类</span>
            <select class="select" id="pub-category" name="category">${categoryOptions}</select>
            <p class="field-error" data-error-for="category"></p>
          </label>
          <label class="field">
            <span class="field-label">书名 <small>1–40 字</small></span>
            <input class="input" id="pub-title" name="title" maxlength="40" placeholder="例如：高等数学（第七版）上册" autocomplete="off" />
            <p class="field-error" data-error-for="title"></p>
          </label>
          <div class="two-col">
            <label class="field">
              <span class="field-label">原价（元）</span>
              <input class="input" id="pub-original" name="originalPrice" inputmode="decimal" placeholder="例如 68.00" autocomplete="off" />
              <p class="field-error" data-error-for="originalPriceCents"></p>
            </label>
            <label class="field">
              <span class="field-label">售价（元）</span>
              <input class="input" id="pub-price" name="price" inputmode="decimal" placeholder="例如 28.00" autocomplete="off" />
              <p class="field-error" data-error-for="priceCents"></p>
            </label>
          </div>
          <label class="field">
            <span class="field-label">书况</span>
            <select class="select" id="pub-condition" name="conditionLevel">${conditionOptions}</select>
            <p class="field-error" data-error-for="conditionLevel"></p>
          </label>
          <label class="field">
            <span class="field-label">书况说明 <small id="pub-note-count">0 / 300</small></span>
            <textarea class="textarea" id="pub-note" name="conditionNote" maxlength="300" placeholder="请至少写 10 个字，说明笔记、划线、磨损、缺页等情况"></textarea>
            <p class="field-error" data-error-for="conditionNote"></p>
          </label>
          <div class="field">
            <div class="upload-box">
              <div class="upload-head">
                <p>上传 1–4 张书籍实拍图<br />JPG / PNG / WebP，单张不超过 5MB</p>
                <button class="upload-trigger" type="button" id="pub-pick">添加实拍图</button>
                <input id="pub-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
              </div>
              <div class="pub-images" id="pub-images"></div>
            </div>
            <p class="field-error" data-error-for="imageKeys"></p>
          </div>
        </div>
        <button class="btn btn-primary" id="pub-submit" type="submit" style="margin-top: 16px">发布到书巷</button>
        <p class="submit-note">发布后会立即出现在「在售」列表中，演示结束后可在运营后台下架。</p>
      </form>
    </div>
  `,
    'publish',
  );

  const form = document.getElementById('publish-form');
  const banner = document.getElementById('pub-banner');
  const noteInput = document.getElementById('pub-note');
  const noteCount = document.getElementById('pub-note-count');
  const fileInput = document.getElementById('pub-files');
  const pickButton = document.getElementById('pub-pick');
  const imagesBox = document.getElementById('pub-images');
  const submitButton = document.getElementById('pub-submit');
  const fields = {
    title: document.getElementById('pub-title'),
    category: document.getElementById('pub-category'),
    originalPriceCents: document.getElementById('pub-original'),
    priceCents: document.getElementById('pub-price'),
    conditionLevel: document.getElementById('pub-condition'),
    conditionNote: noteInput,
    imageKeys: pickButton,
  };

  const resetIdem = () => {
    publishState.idemKey = null;
  };
  form.addEventListener('input', resetIdem);
  form.addEventListener('change', resetIdem);
  noteInput.addEventListener('input', () => {
    noteCount.textContent = `${noteInput.value.length} / 300`;
  });

  const renderImages = () => {
    imagesBox.innerHTML = publishState.images
      .map(
        (image, index) => `<div class="pub-image">
          <img src="${escapeHtml(image.previewUrl)}" alt="实拍图 ${index + 1}" />
          ${image.uploading ? '<div class="pub-image-status">上传中…</div>' : ''}
          <button class="pub-image-remove" type="button" data-remove-image="${index}" aria-label="删除图片">×</button>
        </div>`,
      )
      .join('');
    imagesBox.querySelectorAll('[data-remove-image]').forEach((button) => {
      button.addEventListener('click', () => {
        const index = Number(button.dataset.removeImage);
        const [removed] = publishState.images.splice(index, 1);
        if (removed) {
          try {
            URL.revokeObjectURL(removed.previewUrl);
          } catch {
            /* ignore */
          }
          objectUrls.delete(removed.previewUrl);
        }
        resetIdem();
        renderImages();
      });
    });
  };

  pickButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';
    if (!files.length) return;
    const remaining = 4 - publishState.images.length;
    if (remaining <= 0) {
      toast('最多上传 4 张实拍图');
      return;
    }
    if (files.length > remaining) {
      toast(`最多上传 4 张，本次已选择前 ${remaining} 张`);
    }
    for (const file of files.slice(0, remaining)) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        toast('只支持 JPG / PNG / WebP 图片');
        continue;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast('单张图片不能超过 5MB');
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      objectUrls.add(previewUrl);
      const image = {
        id: ++state.publishImageSeq,
        previewUrl,
        key: '',
        uploading: true,
      };
      publishState.images.push(image);
      resetIdem();
      renderImages();
      uploadListingImage(file)
        .then((result) => {
          if (!publishState.images.includes(image)) return;
          image.key = result.imageKey;
          image.uploading = false;
          resetIdem();
          renderImages();
        })
        .catch((error) => {
          publishState.images = publishState.images.filter((item) => item !== image);
          renderImages();
          toast(error.message || '图片上传失败，请重试');
        });
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    banner.classList.remove('show');
    if (publishState.images.some((image) => image.uploading)) {
      toast('图片还在上传中，请稍候');
      return;
    }
    const draft = {
      category: fields.category.value,
      title: fields.title.value,
      originalPriceCents: parsePriceToCents(fields.originalPriceCents.value),
      priceCents: parsePriceToCents(fields.priceCents.value),
      conditionLevel: fields.conditionLevel.value,
      conditionNote: fields.conditionNote.value,
      imageKeys: publishState.images.map((image) => image.key).filter(Boolean),
    };
    const validation = validateListingInput(draft);
    form.querySelectorAll('.field-error').forEach((el) => {
      el.textContent = '';
      el.classList.remove('show');
    });
    Object.values(fields).forEach((el) => el.classList.remove('has-error'));
    if (!validation.ok) {
      for (const [key, message] of Object.entries(validation.errors)) {
        const errorEl = form.querySelector(`[data-error-for="${key}"]`);
        if (errorEl) {
          errorEl.textContent = message;
          errorEl.classList.add('show');
        }
        fields[key]?.classList.add('has-error');
      }
      form.querySelector('.field-error.show')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const idempotencyKey = publishState.idemKey || (publishState.idemKey = uuid());
    submitButton.disabled = true;
    submitButton.textContent = '发布中…';
    try {
      const listing = await api('/listings', {
        method: 'POST',
        body: validation.payload,
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      toast('发布成功，已上架到书巷');
      clearObjectUrls();
      state.publish = null;
      if (seq === state.renderSeq) {
        navigate(`/detail/${encodeURIComponent(listing.id)}`);
      }
    } catch (error) {
      banner.textContent = error.message || '发布失败，请重试';
      banner.classList.add('show');
      toast(error.message || '发布失败，请重试');
      submitButton.disabled = false;
      submitButton.textContent = '发布到书巷';
    }
  });
}

/* ---------- My listings / listing edit ---------- */

function statusHintForMine(status) {
  if (status === 'SOLD') return '已售出，不可编辑或重新上架';
  if (status === 'RESERVATION_PENDING' || status === 'RESERVED') return '预约处理中，暂不可编辑或下架';
  if (status === 'FORCE_DELISTED' || status === 'REMOVED') return '平台处置记录长期保留且只读';
  return '当前状态不可操作';
}

function renderMyListings(seq) {
  setShell(
    `${navBar('我的发布', '#/profile')}<div class="page-body" id="my-listings-content"><div class="spinner"></div></div>`,
  );
  (async () => {
    try {
      const [me, mine] = await Promise.all([api('/me'), api('/me/listings?limit=50')]);
      if (seq !== state.renderSeq) return;
      state.me = me;
      const listings = Array.isArray(mine?.items) ? mine.items : [];
      const canWrite = me.status === 'ACTIVE';
      const box = document.getElementById('my-listings-content');
      if (!box) return;
      const cards = listings.length
        ? listings
            .map((item) => {
              const status = item.status || '';
              const editable = canWrite && (status === 'ON_SALE' || status === 'DELISTED');
              const canDelist = canWrite && status === 'ON_SALE';
              const canRelist = canWrite && status === 'DELISTED';
              const closed = status === 'FORCE_DELISTED' || status === 'REMOVED';
              const actions = [
                editable
                  ? `<button class="btn btn-sm btn-ghost" type="button" data-ml-action="edit" data-id="${escapeHtml(item.id)}">编辑</button>`
                  : '',
                canDelist
                  ? `<button class="btn btn-sm btn-danger-ghost" type="button" data-ml-action="delist" data-id="${escapeHtml(item.id)}">下架</button>`
                  : '',
                canRelist
                  ? `<button class="btn btn-sm btn-primary" type="button" data-ml-action="relist" data-id="${escapeHtml(item.id)}">重新上架</button>`
                  : '',
                closed ? '<a class="btn btn-sm btn-ghost" href="#/enforcement">查看处置与申诉</a>' : '',
                !editable && !closed && !canDelist && !canRelist
                  ? `<span class="muted">${escapeHtml(statusHintForMine(status))}</span>`
                  : '',
              ]
                .filter(Boolean)
                .join('');
              return `<div class="mine-item">
                <a class="my-listing" href="#/detail/${encodeURIComponent(item.id)}">
                  ${miniCover(item)}
                  <div class="my-listing-main">
                    <p class="my-listing-title">${escapeHtml(item.title)}</p>
                    <div class="my-listing-meta">
                      <span class="my-listing-price">${formatPrice(item.priceCents)}</span>
                      ${item.priceCents < item.originalPriceCents ? `<span style="color: var(--muted); text-decoration: line-through">${formatPrice(item.originalPriceCents)}</span>` : ''}
                      <span class="status-chip ${status !== 'ON_SALE' ? 'off' : ''}">${escapeHtml(statusLabel(status))}</span>
                    </div>
                    <div class="field-hint" style="margin-top:4px">${escapeHtml(conditionLabel(item.conditionLevel))} · ${escapeHtml(categoryLabel(item.category))}</div>
                  </div>
                </a>
                ${actions ? `<div class="mine-actions">${actions}</div>` : ''}
              </div>`;
            })
            .join('')
        : stateCard('书', '还没有发布过书目', '把闲置的教材或课外书发布出来，等一位需要的同学。', '去发布第一本书', 'ml-go-publish');
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">我的发布</h1>
          <p class="auth-lead">管理你发布过的全部书目；当前状态以服务端为准。</p>
        </div>
        ${me.status === 'BANNED' ? '<div class="banned-banner">账号已被封禁，当前仅可只读查看书目与状态，不能编辑、下架或重新上架。</div>' : ''}
        <div class="auth-msg" id="ml-msg"></div>
        ${cards}
        ${listings.length ? '<div class="field-hint center" style="margin-top:14px">已展示全部书目</div>' : ''}
      `;
      document.getElementById('ml-go-publish')?.addEventListener('click', () => navigate('/publish'));
      box.querySelectorAll('[data-ml-action]').forEach((button) => {
        button.addEventListener('click', async () => {
          const id = button.dataset.id;
          const action = button.dataset.mlAction;
          if (action === 'edit') {
            navigate(`/edit/${encodeURIComponent(id)}`);
            return;
          }
          if (action === 'delist') {
            openActionModal({
              title: '下架这本旧书？',
              message: '下架后其他同学将看不到这本书，之后可以重新上架。',
              confirmText: '确认下架',
              onConfirm: async () => {
                await api(`/listings/${encodeURIComponent(id)}/delist`, { method: 'POST' });
                toast('已下架');
                renderRoute();
              },
            });
            return;
          }
          if (action === 'relist') {
            openActionModal({
              title: '重新上架这本旧书？',
              message: '重新上架后会立即出现在在售列表中。',
              confirmText: '重新上架',
              onConfirm: async () => {
                await api(`/listings/${encodeURIComponent(id)}/relist`, { method: 'POST' });
                toast('已重新上架');
                renderRoute();
              },
            });
          }
        });
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('my-listings-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '我的发布没有加载成功', error.message || '请稍后重试', '重新加载', 'ml-retry')}</div>`;
      document.getElementById('ml-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function renderListingEdit(seq, id) {
  if (!id) {
    navigate('/my-listings');
    return;
  }
  setShell(
    `${navBar('编辑旧书', `#/detail/${encodeURIComponent(id)}`)}<div class="page-body" id="listing-edit-content"><div class="spinner"></div></div>`,
  );
  const localUrls = new Set();
  (async () => {
    try {
      const item = await api(`/listings/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      if (state.me?.id !== item.seller?.id) {
        const box = document.getElementById('listing-edit-content');
        if (box) box.innerHTML = `<div style="padding:24px">${stateCard('!', '只能编辑自己发布的旧书', '请返回我的发布列表选择自己的书目。', '返回我的发布', 'edit-back')}</div>`;
        document.getElementById('edit-back')?.addEventListener('click', () => navigate('/my-listings'));
        return;
      }
      const editable = item.status === 'ON_SALE' || item.status === 'DELISTED';
      const box = document.getElementById('listing-edit-content');
      if (!box) return;
      if (!editable) {
        box.innerHTML = `<div style="padding:24px">${stateCard('!', '当前状态不可编辑', `书目当前状态为「${statusLabel(item.status)}」。`, '查看书目', 'edit-back')}</div>`;
        document.getElementById('edit-back')?.addEventListener('click', () => navigate(`/detail/${encodeURIComponent(id)}`));
        return;
      }
      const images = [];
      const rawKeys = Array.isArray(item.imageKeys) && item.imageKeys.length
        ? item.imageKeys
        : item.coverImageKey
          ? [item.coverImageKey]
          : [];
      for (const key of rawKeys) {
        const previewUrl = imageUrlFor(key);
        if (previewUrl) images.push({ previewUrl, key, uploading: false, isNew: false });
      }
      const categoryOptions = CATEGORIES.map(
        (cat) => `<option value="${escapeHtml(cat.key)}" ${cat.key === item.category ? 'selected' : ''}>${escapeHtml(cat.label)}</option>`,
      ).join('');
      const conditionOptions = CONDITIONS.map(
        (cond) => `<option value="${escapeHtml(cond.key)}" ${cond.key === item.conditionLevel ? 'selected' : ''}>${escapeHtml(cond.label)}</option>`,
      ).join('');
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">编辑旧书</h1>
          <p class="auth-lead">修改后会立即更新在售信息，实拍图第一张将作为封面。</p>
        </div>
        <div class="form-banner-error" id="ed-banner"></div>
        <form id="edit-form" class="form-card" novalidate>
          <label class="field">
            <span class="field-label">书籍分类</span>
            <select class="select" id="ed-category">${categoryOptions}</select>
            <p class="field-error" data-ed-error="category"></p>
          </label>
          <label class="field">
            <span class="field-label">书名 <small>1–40 字</small></span>
            <input class="input" id="ed-title" maxlength="40" value="${escapeHtml(item.title)}" autocomplete="off" />
            <p class="field-error" data-ed-error="title"></p>
          </label>
          <div class="two-col">
            <label class="field">
              <span class="field-label">原价（元）</span>
              <input class="input" id="ed-original" inputmode="decimal" value="${(item.originalPriceCents / 100).toFixed(2)}" autocomplete="off" />
              <p class="field-error" data-ed-error="originalPriceCents"></p>
            </label>
            <label class="field">
              <span class="field-label">售价（元）</span>
              <input class="input" id="ed-price" inputmode="decimal" value="${(item.priceCents / 100).toFixed(2)}" autocomplete="off" />
              <p class="field-error" data-ed-error="priceCents"></p>
            </label>
          </div>
          <label class="field">
            <span class="field-label">书况</span>
            <select class="select" id="ed-condition">${conditionOptions}</select>
            <p class="field-error" data-ed-error="conditionLevel"></p>
          </label>
          <label class="field">
            <span class="field-label">书况说明 <small id="ed-note-count">${safeLength(item.conditionNote || '')} / 300</small></span>
            <textarea class="textarea" id="ed-note" maxlength="300">${escapeHtml(item.conditionNote || '')}</textarea>
            <p class="field-error" data-ed-error="conditionNote"></p>
          </label>
          <div class="field">
            <div class="upload-box">
              <div class="upload-head">
                <p>上传 1–4 张书籍实拍图<br />JPG / PNG / WebP，单张不超过 5MB</p>
                <button class="upload-trigger" type="button" id="ed-pick">添加实拍图</button>
                <input id="ed-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
              </div>
              <div class="pub-images" id="ed-images"></div>
            </div>
            <p class="field-error" data-ed-error="imageKeys"></p>
          </div>
          <button class="btn btn-primary" id="ed-submit" type="submit" style="margin-top:16px">保存修改</button>
        </form>
      `;
      const form = document.getElementById('edit-form');
      const banner = document.getElementById('ed-banner');
      const noteInput = document.getElementById('ed-note');
      const noteCount = document.getElementById('ed-note-count');
      const fileInput = document.getElementById('ed-files');
      const pickButton = document.getElementById('ed-pick');
      const imagesBox = document.getElementById('ed-images');
      const submitButton = document.getElementById('ed-submit');
      const fieldMap = {
        category: document.getElementById('ed-category'),
        title: document.getElementById('ed-title'),
        originalPriceCents: document.getElementById('ed-original'),
        priceCents: document.getElementById('ed-price'),
        conditionLevel: document.getElementById('ed-condition'),
        conditionNote: noteInput,
        imageKeys: pickButton,
      };
      noteInput.addEventListener('input', () => {
        noteCount.textContent = `${noteInput.value.length} / 300`;
      });
      const renderEditImages = () => {
        imagesBox.innerHTML = images
          .map(
            (image, index) => `<div class="pub-image">
              <img src="${escapeHtml(image.previewUrl)}" alt="实拍图 ${index + 1}" />
              ${image.uploading ? '<div class="pub-image-status">上传中…</div>' : ''}
              <button class="pub-image-remove" type="button" data-edit-remove="${index}" aria-label="删除图片">×</button>
            </div>`,
          )
          .join('');
        imagesBox.querySelectorAll('[data-edit-remove]').forEach((button) => {
          button.addEventListener('click', () => {
            const index = Number(button.dataset.editRemove);
            const [removed] = images.splice(index, 1);
            if (removed?.isNew) {
              try {
                URL.revokeObjectURL(removed.previewUrl);
              } catch {
                /* ignore */
              }
              localUrls.delete(removed.previewUrl);
            }
            renderEditImages();
          });
        });
      };
      renderEditImages();
      pickButton.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', () => {
        const files = Array.from(fileInput.files || []);
        fileInput.value = '';
        if (!files.length) return;
        const remaining = 4 - images.length;
        if (remaining <= 0) {
          toast('最多上传 4 张实拍图');
          return;
        }
        if (files.length > remaining) {
          toast(`最多上传 4 张，本次已选择前 ${remaining} 张`);
        }
        for (const file of files.slice(0, remaining)) {
          if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            toast('只支持 JPG / PNG / WebP 图片');
            continue;
          }
          if (file.size > 5 * 1024 * 1024) {
            toast('单张图片不能超过 5MB');
            continue;
          }
          const previewUrl = URL.createObjectURL(file);
          localUrls.add(previewUrl);
          const image = { previewUrl, key: '', uploading: true, isNew: true };
          images.push(image);
          renderEditImages();
          uploadListingImage(file)
            .then((result) => {
              if (!images.includes(image)) return;
              image.key = result.imageKey;
              image.uploading = false;
              renderEditImages();
            })
            .catch((error) => {
              const index = images.indexOf(image);
              if (index >= 0) images.splice(index, 1);
              renderEditImages();
              toast(error.message || '图片上传失败，请重试');
            });
        }
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        banner.classList.remove('show');
        if (images.some((image) => image.uploading)) {
          toast('图片还在上传中，请稍候');
          return;
        }
        const draft = {
          category: fieldMap.category.value,
          title: fieldMap.title.value,
          originalPriceCents: parsePriceToCents(fieldMap.originalPriceCents.value),
          priceCents: parsePriceToCents(fieldMap.priceCents.value),
          conditionLevel: fieldMap.conditionLevel.value,
          conditionNote: fieldMap.conditionNote.value,
          imageKeys: images.map((image) => image.key).filter(Boolean),
        };
        const validation = validateListingInput(draft);
        form.querySelectorAll('[data-ed-error]').forEach((el) => {
          el.textContent = '';
          el.classList.remove('show');
        });
        Object.values(fieldMap).forEach((el) => el.classList.remove('has-error'));
        if (!validation.ok) {
          for (const [key, message] of Object.entries(validation.errors)) {
            const errorEl = form.querySelector(`[data-ed-error="${key}"]`);
            if (errorEl) {
              errorEl.textContent = message;
              errorEl.classList.add('show');
            }
            fieldMap[key]?.classList.add('has-error');
          }
          form.querySelector('.field-error.show')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
        submitButton.disabled = true;
        submitButton.textContent = '保存中…';
        try {
          await api(`/listings/${encodeURIComponent(id)}`, { method: 'PUT', body: validation.payload });
          for (const url of localUrls) URL.revokeObjectURL(url);
          toast('修改已保存');
          if (seq === state.renderSeq) navigate(`/detail/${encodeURIComponent(id)}`);
        } catch (error) {
          banner.textContent = error.message || '保存失败，请重试';
          banner.classList.add('show');
          submitButton.disabled = false;
          submitButton.textContent = '保存修改';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('listing-edit-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '书目加载失败', error.message || '请稍后重试', '返回我的发布', 'edit-back')}</div>`;
      document.getElementById('edit-back')?.addEventListener('click', () => navigate('/my-listings'));
    }
  })();
}

/* ---------- Messages & chat ---------- */

function miniCover(item) {
  const cover = imageUrlFor(item?.coverImageKey);
  return `<div class="mini-cover">
    <div class="mini-cover-fallback">${escapeHtml(firstChar(item?.title || '书'))}</div>
    ${cover ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy" />` : ''}
  </div>`;
}

function renderMessages(seq) {
  setShell(
    `${navBar('消息')}<div class="page-body" id="messages-content"><div class="spinner"></div></div>`,
    'messages',
  );
  (async () => {
    try {
      const { data, meta } = await apiEnvelope('/conversations?limit=20');
      if (seq !== state.renderSeq) return;
      state.totalUnread = Number(meta?.totalUnread) || 0;
      updateMessagesBadge();
      const items = Array.isArray(data?.items) ? data.items : [];
      const box = document.getElementById('messages-content');
      if (!box) return;
      if (!items.length) {
        box.innerHTML = stateCard('信', '还没有消息', '在书目详情页点击「联系卖家」就能开启对话。', '去逛逛', 'msg-go-home');
        document.getElementById('msg-go-home')?.addEventListener('click', () => navigate('/home'));
        return;
      }
      const totalText = state.totalUnread > 0 ? `${state.totalUnread} 条未读` : '全部已读';
      box.innerHTML = `
        <div class="section-heading">
          <h2 class="section-title">我的会话</h2>
          <span class="unread-chip" style="${state.totalUnread > 0 ? '' : 'background: rgba(28,74,62,.08); color: var(--muted)'}">${escapeHtml(totalText)}</span>
        </div>
        <div class="conversation-list">
          ${items
            .map((conv) => {
              const preview = conv.lastEntryPreview || '暂无消息';
              const counterpart = conv.counterpart?.nickname || '同学';
              return `<a class="conversation-card fade-in" href="#/chat/${encodeURIComponent(conv.id)}">
                ${miniCover(conv.listing)}
                <div class="conversation-main">
                  <div class="conversation-top"><span class="conversation-name">${escapeHtml(counterpart)}</span><span class="conversation-time">${escapeHtml(formatTime(conv.lastEntryAt || conv.createdAt))}</span></div>
                  <div class="conversation-listing">${escapeHtml(conv.listing?.title || '关联书目')}</div>
                  <p class="conversation-preview">${escapeHtml(preview)}</p>
                </div>
                ${conv.unreadCount > 0 ? `<span class="unread-dot">${conv.unreadCount > 99 ? '99+' : conv.unreadCount}</span>` : ''}
              </a>`;
            })
            .join('')}
        </div>
        <p class="readonly-note">演示版消息为只读展示，不支持发送新消息。</p>
      `;
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('messages-content');
      if (!box) return;
      box.innerHTML = stateCard('!', '消息加载失败', error.message || '请稍后重试', '重新加载', 'msg-retry');
      document.getElementById('msg-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

const RESERVATION_STATUS_LABELS = {
  PENDING_CONFIRMATION: '待确认',
  CONFIRMED: '待交易',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
  CANCELLED: '已取消',
  EXPIRED: '已失效',
};

const CANCELLED_BY_LABELS = { BUYER: '买家', SELLER: '卖家', PLATFORM: '平台' };

function reservationStatusLabel(status) {
  return RESERVATION_STATUS_LABELS[status] || status || '';
}

function chatEntryHtml(entry, myId, counterpartName) {
  if (entry.kind === 'RESERVATION_CARD') {
    const card = entry.cardSnapshot || {};
    return `<div class="reservation-chat-card" data-entry-id="${escapeHtml(entry.id)}">
      <div class="reservation-chat-head"><span>预约卡片 · 只读</span><span>${escapeHtml(reservationStatusLabel(card.status))}</span></div>
      <strong>线下验书预约</strong>
      <p>时段：${escapeHtml(formatDateTime(card.slotStart))} – ${escapeHtml(formatDateTime(card.slotEnd))}</p>
      <p>地点：${escapeHtml(card.locationName || '以预约为准')}</p>
      ${card.note ? `<p>备注：${escapeHtml(card.note)}</p>` : ''}
      <div class="message-time">${escapeHtml(formatTime(entry.createdAt))}</div>
    </div>`;
  }
  const mine = entry.actorUserId === myId;
  const text = entry.body || '（空消息）';
  const actorName = mine ? state.me?.nickname : counterpartName;
  return `<div class="message-row ${mine ? 'is-mine' : ''}" data-entry-id="${escapeHtml(entry.id)}">
    <div class="message-avatar">${escapeHtml(firstChar(actorName))}</div>
    <div>
      <div class="message-bubble">${escapeHtml(text)}</div>
      <div class="message-time">${escapeHtml(formatTime(entry.createdAt))}</div>
      ${!mine && entry.kind === 'TEXT' ? `<div class="message-report"><a href="#/report?type=MESSAGE&id=${encodeURIComponent(entry.id)}">举报此消息</a></div>` : ''}
    </div>
  </div>`;
}

function renderChat(seq, conversationId) {
  if (!conversationId) {
    navigate('/messages');
    return;
  }
  setShell(`${navBar('对话', '#/messages')}<div id="chat-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const { data, meta } = await apiEnvelope(
        `/conversations/${encodeURIComponent(conversationId)}/entries?limit=100`,
      );
      if (seq !== state.renderSeq) return;
      const conversation = meta?.conversation || {};
      const entries = Array.isArray(data?.items) ? data.items.slice() : [];
      const counterpart = conversation.counterpart?.nickname || '同学';
      const counterpartId = conversation.counterpart?.id || '';
      const listing = conversation.listing || {};
      const myId = state.me?.id;
      const readOnly = state.me?.status === 'BANNED';
      let lastEntryId = entries.length ? entries[entries.length - 1].id : null;
      let pollTimer = null;
      let sending = false;
      let pendingSend = null;
      const rowsHtml = () =>
        entries.length
          ? entries.map((entry) => chatEntryHtml(entry, myId, counterpart)).join('')
          : '<div class="state-card" style="margin-top:12px">还没有消息记录，发一条文字消息打个招呼吧。</div>';
      const markRead = (entryId) => {
        if (!entryId) return;
        api(`/conversations/${encodeURIComponent(conversationId)}/read`, {
          method: 'POST',
          body: { lastReadEntryId: entryId },
        })
          .then(() => {
            const unread = Number(conversation.unreadCount) || 0;
            if (unread > 0) {
              state.totalUnread = Math.max(0, state.totalUnread - unread);
              conversation.unreadCount = 0;
              updateMessagesBadge();
            }
          })
          .catch(() => {});
      };
      setShell(`${navBar('对话', '#/messages')}
        <div class="chat-wrap" id="chat-content">
          <div class="chat-context">
            ${miniCover(listing)}
            <div style="flex:1;min-width:0">
              <strong>与 ${escapeHtml(counterpart)} 的对话</strong>
              <span>关于《${escapeHtml(listing.title || '关联书目')}》 · <a href="#/detail/${encodeURIComponent(listing.id || '')}" style="color: var(--ink); text-decoration: underline;">查看书目</a></span>
            </div>
          </div>
          <div class="chat-meta-row">
            <span>${readOnly ? '账号当前为只读状态，不能发送消息' : '仅文字消息 · 最多 500 字'}</span>
            ${!readOnly && counterpartId ? `<a href="#/report?type=USER&id=${encodeURIComponent(counterpartId)}">举报对方</a>` : ''}
          </div>
          <div id="chat-messages" class="chat-messages">${rowsHtml()}</div>
        </div>
        ${
          readOnly
            ? '<div class="chat-readonly" style="margin:12px 16px 24px">账号已被限制发言，仅可查看历史消息。</div>'
            : `<form class="chat-composer" id="chat-composer">
                <div class="chat-composer-row">
                  <textarea class="chat-input" id="chat-input" rows="1" maxlength="500" placeholder="输入文字消息，最多 500 字…"></textarea>
                  <button class="btn btn-primary chat-send" id="chat-send" type="submit">发送</button>
                </div>
                <div class="chat-composer-meta"><span>仅文字消息 · 超时重试沿用同一发送标识</span><span id="chat-count">0 / 500</span></div>
              </form>`
        }
      `);
      const scroller = app.querySelector('.screen');
      const scrollBottom = () => {
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      };
      scrollBottom();
      if (lastEntryId && Number(conversation.unreadCount) > 0) markRead(lastEntryId);

      const poll = async () => {
        if (seq !== state.renderSeq) return;
        try {
          const path = `/conversations/${encodeURIComponent(conversationId)}/entries?limit=100${lastEntryId ? `&afterId=${encodeURIComponent(lastEntryId)}` : ''}`;
          const { data: pollData, meta: pollMeta } = await apiEnvelope(path);
          if (seq !== state.renderSeq) return;
          const incoming = Array.isArray(pollData?.items) ? pollData.items : [];
          if (incoming.length) {
            const known = new Set(entries.map((entry) => String(entry.id)));
            let added = false;
            for (const entry of incoming) {
              if (!known.has(String(entry.id))) {
                entries.push(entry);
                known.add(String(entry.id));
                lastEntryId = entry.id;
                added = true;
              }
            }
            if (pollMeta?.conversation) Object.assign(conversation, pollMeta.conversation);
            if (added) {
              const rowsBox = document.getElementById('chat-messages');
              if (rowsBox) rowsBox.innerHTML = rowsHtml();
              scrollBottom();
              markRead(lastEntryId);
            }
          }
        } catch {
          /* 轮询失败时保持现有消息，下一轮再试 */
        }
        if (seq === state.renderSeq) {
          pollTimer = window.setTimeout(poll, 4000);
        }
      };
      pollTimer = window.setTimeout(poll, 4000);
      window.setTimeout(() => {
        if (seq !== state.renderSeq && pollTimer) window.clearTimeout(pollTimer);
      }, 100);

      if (!readOnly) {
        const form = document.getElementById('chat-composer');
        const input = document.getElementById('chat-input');
        const sendButton = document.getElementById('chat-send');
        const countEl = document.getElementById('chat-count');
        input.addEventListener('input', () => {
          countEl.textContent = `${safeLength(input.value)} / 500`;
        });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            form.requestSubmit();
          }
        });
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (sending) return;
          const body = input.value.trim();
          if (!body) {
            toast('请输入消息内容');
            return;
          }
          if (safeLength(body) > 500) {
            toast('消息最多 500 个字符');
            return;
          }
          if (pendingSend && pendingSend.body !== body) pendingSend = null;
          if (!pendingSend) pendingSend = { body, clientMessageId: uuid() };
          sending = true;
          sendButton.disabled = true;
          sendButton.textContent = '发送中…';
          try {
            const entry = await api(
              `/conversations/${encodeURIComponent(conversationId)}/messages`,
              { method: 'POST', body: { body: pendingSend.body, clientMessageId: pendingSend.clientMessageId } },
            );
            if (!entries.some((item) => String(item.id) === String(entry.id))) {
              entries.push(entry);
            }
            lastEntryId = entry.id;
            pendingSend = null;
            input.value = '';
            countEl.textContent = '0 / 500';
            const rowsBox = document.getElementById('chat-messages');
            if (rowsBox) rowsBox.innerHTML = rowsHtml();
            scrollBottom();
          } catch (error) {
            toast(error.message || '发送失败，请重试');
          } finally {
            sending = false;
            sendButton.disabled = false;
            sendButton.textContent = '发送';
          }
        });
      }
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('chat-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '对话加载失败', error.message || '请稍后重试', '返回消息', 'chat-back')}</div>`;
      document.getElementById('chat-back')?.addEventListener('click', () => navigate('/messages'));
    }
  })();
}

const REPORT_REASONS = [
  { value: 'FALSE_INFO', label: '虚假信息' },
  { value: 'PROHIBITED_BOOK', label: '违禁书刊' },
  { value: 'FRAUD', label: '诈骗' },
  { value: 'HARASSMENT', label: '骚扰' },
  { value: 'OTHER', label: '其他' },
];
const REPORT_TARGET_LABELS = { LISTING: '书目', USER: '用户', MESSAGE: '消息' };
const REPORT_STATUS_LABELS = { OPEN: '待处理', IN_REVIEW: '复核中', RESOLVED: '已处理', DISMISSED: '不成立' };
const SCAN_STATUS_LABELS = { PENDING: '待扫描', PASSED: '已通过', FLAGGED: '建议人工优先复核' };
const APPEAL_STATUS_LABELS = { SUBMITTED: '已提交', UNDER_REVIEW: '复核中', ACCEPTED: '已通过', REJECTED: '已驳回' };
const CASE_TYPE_LABELS = { FORCE_DELIST: '强制下架', PERMANENT_REMOVE: '永久移除' };
const CASE_STATUS_LABELS = { ACTIVE: '生效中', REVOKED: '已撤销' };
const RESTORATION_LABELS = { ON_SALE: '恢复在售', FORCE_DELISTED: '恢复为强制下架（需整改）' };
const REASON_LABELS = Object.fromEntries(REPORT_REASONS.map((item) => [item.value, item.label]));

function reasonLabel(value) {
  return REASON_LABELS[value] || value || '—';
}

function renderReport(seq, route) {
  const targetType = route.query.get('type') || '';
  const targetId = route.query.get('id') || '';
  const validTarget = ['LISTING', 'USER', 'MESSAGE'].includes(targetType) && targetId.trim();
  setShell(`${navBar('提交举报', '#/home')}<div class="page-body" id="report-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const me = await api('/me');
      if (seq !== state.renderSeq) return;
      state.me = me;
      const box = document.getElementById('report-content');
      if (!box) return;
      if (!validTarget) {
        box.innerHTML = `<div style="padding:24px">${stateCard('!', '举报目标缺失', '请从书目详情、聊天对方资料或消息位置进入举报。', '返回首页', 'report-home')}</div>`;
        document.getElementById('report-home')?.addEventListener('click', () => navigate('/home'));
        return;
      }
      const readOnly = me.status === 'BANNED';
      let reasonCode = '';
      let idemKey = null;
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">提交举报</h1>
          <p class="auth-lead">仅用于校内违规线索反馈，举报原文仅本人与授权运营可见，不通知被举报方。</p>
        </div>
        <div class="panel-card">
          <span class="field-label">举报目标</span>
          <p style="margin:6px 0 0;font-size:14px;font-weight:700">${escapeHtml(REPORT_TARGET_LABELS[targetType])} · ${escapeHtml(targetId)}</p>
          <p class="field-hint" style="margin-top:8px">支持书目、用户、会话消息三类目标；不存在的目标会被服务端拒绝。举报文本按纯文本保存，请勿填写手机号等敏感信息。</p>
        </div>
        ${readOnly ? '<div class="banned-banner">账号已被封禁，不能提交新举报；仍可查看本人举报进度与处置申诉。</div>' : ''}
        <div class="auth-msg" id="report-msg"></div>
        <div id="report-form-wrap">
          <div class="auth-card">
            <h2 class="auth-card-title">举报原因（单选）</h2>
            <div class="reason-grid" id="report-reasons">
              ${REPORT_REASONS.map((reason) => `<button class="reason-chip" type="button" data-reason="${reason.value}">${escapeHtml(reason.label)}</button>`).join('')}
            </div>
            <label class="field" style="margin-top:14px">
              <span class="field-label">补充说明 <small id="report-count">0/500</small></span>
              <textarea class="textarea" id="report-detail" maxlength="500" placeholder="可填写时间、情形等具体说明（0–500 字），不要填写手机号等敏感信息"></textarea>
            </label>
            <button class="btn btn-primary" type="button" id="report-submit">提交举报</button>
          </div>
          <a class="btn btn-ghost" href="#/my-reports" style="width:100%;margin-top:12px">查看我的举报进度</a>
        </div>
      `;
      const msg = document.getElementById('report-msg');
      const showMsg = (text, success = false) => {
        msg.textContent = text;
        msg.classList.toggle('is-success', success);
        msg.classList.add('show');
      };
      if (readOnly) {
        document.getElementById('report-form-wrap')?.remove();
        return;
      }
      const detailInput = document.getElementById('report-detail');
      const countEl = document.getElementById('report-count');
      const submitButton = document.getElementById('report-submit');
      detailInput.addEventListener('input', () => {
        countEl.textContent = `${safeLength(detailInput.value)}/500`;
        idemKey = null;
      });
      box.querySelectorAll('[data-reason]').forEach((chip) => {
        chip.addEventListener('click', () => {
          reasonCode = chip.dataset.reason;
          idemKey = null;
          box.querySelectorAll('[data-reason]').forEach((node) => node.classList.toggle('is-active', node === chip));
        });
      });
      submitButton.addEventListener('click', async () => {
        msg.classList.remove('show', 'is-success');
        if (!reasonCode) {
          showMsg('请选择举报原因');
          return;
        }
        const detail = detailInput.value.trim();
        if (safeLength(detail) > 500) {
          showMsg('举报说明最多 500 个字符');
          return;
        }
        if (!idemKey) idemKey = uuid();
        submitButton.disabled = true;
        submitButton.textContent = '正在提交…';
        try {
          const report = await api('/reports', {
            method: 'POST',
            body: { targetType, targetId: targetId.trim(), reasonCode, detail },
            headers: { 'Idempotency-Key': idemKey },
          });
          showMsg(`举报已受理，受理编号：${report.id || '已生成'}`, true);
          toast('举报已提交，感谢你的反馈');
          document.getElementById('report-form-wrap')?.remove();
          box.insertAdjacentHTML(
            'beforeend',
            `<div class="btn-row" style="display:flex;gap:10px;margin-top:16px"><a class="btn btn-primary" href="#/my-reports" style="flex:1">查看我的举报</a><a class="btn btn-ghost" href="#/home" style="flex:1">返回首页</a></div>`,
          );
        } catch (error) {
          showMsg(error.message || '举报提交失败，请稍后重试');
          submitButton.disabled = false;
          submitButton.textContent = '提交举报';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('report-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '举报页面加载失败', error.message || '请稍后重试', '返回首页', 'report-home')}</div>`;
      document.getElementById('report-home')?.addEventListener('click', () => navigate('/home'));
    }
  })();
}

function renderMyReports(seq) {
  setShell(`${navBar('我的举报', '#/profile')}<div class="page-body" id="my-reports-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const { data, meta } = await apiEnvelope('/me/reports?limit=50');
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const total = Number(meta?.total) || items.length;
      const box = document.getElementById('my-reports-content');
      if (!box) return;
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">我的举报</h1>
          <p class="auth-lead">只展示你本人提交的举报受理与处理状态，不展示其他用户或举报原文证据。</p>
        </div>
        ${items.length ? `<div class="section-heading"><span class="muted" style="font-size:12px">共 ${total} 条举报记录</span></div>` : ''}
        <div class="record-list">
          ${
            items.length
              ? items
                  .map((report) => {
                    const statusTone =
                      report.status === 'RESOLVED'
                        ? 'tag-green'
                        : report.status === 'DISMISSED'
                          ? 'tag-gray'
                          : 'tag-gold';
                    return `<div class="record-card fade-in">
                      <div class="record-head"><span class="tag ${statusTone}">${escapeHtml(REPORT_STATUS_LABELS[report.status] || report.status)}</span><span class="muted" style="font-size:11px">${escapeHtml(SCAN_STATUS_LABELS[report.scanStatus] || report.scanStatus)}</span></div>
                      <p class="record-target">${escapeHtml(REPORT_TARGET_LABELS[report.targetType] || report.targetType)} · ${escapeHtml(report.targetId)}</p>
                      <p class="record-line">举报原因：${escapeHtml(reasonLabel(report.reasonCode))}</p>
                      <p class="record-line">补充说明：${escapeHtml((report.detail || '').trim() || '未填写补充说明')}</p>
                      <p class="record-line">处理结论：${escapeHtml((report.resolutionNote || '').trim() || '尚未填写处理结论')}</p>
                      <p class="record-meta">受理编号：${escapeHtml(report.id)}</p>
                      <p class="record-meta">提交时间：${escapeHtml(formatDateTime(report.createdAt))} · 处理时间：${escapeHtml(report.handledAt ? formatDateTime(report.handledAt) : '尚未处理')}</p>
                    </div>`;
                  })
                  .join('')
              : stateCard('报', '还没有提交过举报', '在书目详情、聊天对方资料或相关消息位置可以提交举报。', '去首页看看书', 'mr-home')
          }
        </div>
      `;
      document.getElementById('mr-home')?.addEventListener('click', () => navigate('/home'));
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('my-reports-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '举报进度加载失败', error.message || '请稍后重试', '重新加载', 'mr-retry')}</div>`;
      document.getElementById('mr-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

/* ---------- Booking & reservations ---------- */

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function shanghaiParts(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + 8 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
    weekday: WEEKDAYS[d.getUTCDay()] || '',
    monthDay: `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
  };
}

function formatSlotRange(start, end) {
  const s = shanghaiParts(start);
  const e = shanghaiParts(end);
  if (!s) return '—';
  return `${s.date} ${s.time}–${e ? e.time : ''}`;
}

function groupBookingSlots(slots) {
  const groups = [];
  const byDate = new Map();
  for (const slot of slots || []) {
    const start = shanghaiParts(slot.start);
    const end = shanghaiParts(slot.end);
    if (!start || !end) continue;
    let group = byDate.get(start.date);
    if (!group) {
      group = { dateKey: start.date, dateLabel: start.monthDay, weekdayLabel: start.weekday, slots: [] };
      byDate.set(start.date, group);
      groups.push(group);
    }
    group.slots.push({ start: slot.start, end: slot.end, rangeText: `${start.time}–${end.time}` });
  }
  return groups;
}

function renderBooking(seq, listingId) {
  if (!listingId) {
    navigate('/home');
    return;
  }
  setShell(
    `${navBar('预约交易', `#/detail/${encodeURIComponent(listingId)}`)}<div class="page-body" id="booking-content"><div class="spinner"></div></div>`,
  );
  (async () => {
    try {
      const [listing, config, locationsRes] = await Promise.all([
        api(`/listings/${encodeURIComponent(listingId)}`),
        api('/config/booking'),
        api('/locations'),
      ]);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('booking-content');
      if (!box) return;
      const isMine = state.me?.id === listing.seller?.id;
      if (listing.status !== 'ON_SALE' || isMine) {
        const copy = isMine
          ? '不能预约自己发布的旧书。'
          : `当前书目状态为「${statusLabel(listing.status)}」，暂不可预约。`;
        box.innerHTML = `<div style="padding:16px 0">${stateCard('约', '当前不可预约', copy, '返回书目详情', 'booking-back')}</div>`;
        document.getElementById('booking-back')?.addEventListener('click', () => navigate(`/detail/${encodeURIComponent(listingId)}`));
        return;
      }
      const locations = (Array.isArray(locationsRes?.items) ? locationsRes.items : []).filter((loc) => loc.enabled === true);
      const groups = groupBookingSlots(config?.slots || []);
      if (!groups.length || !locations.length) {
        const copy = !groups.length ? '可能是今日可约时间已结束或运营调整，请稍后刷新。' : '运营尚未配置启用地点，请稍后刷新。';
        box.innerHTML = `<div style="padding:16px 0">${stateCard('空', '当前暂无可预约资源', copy, '刷新可约时段', 'booking-refresh-empty')}</div>`;
        document.getElementById('booking-refresh-empty')?.addEventListener('click', () => renderRoute());
        return;
      }
      let selectedDate = groups[0].dateKey;
      let selectedSlotStart = '';
      let selectedLocationId = locations[0].id;
      let idemKey = null;
      box.innerHTML = `
        <div class="panel-card">
          <div class="booking-book">
            ${miniCover(listing)}
            <div>
              <div class="booking-book-title">${escapeHtml(listing.title)}</div>
              <div class="booking-book-meta">${formatPrice(listing.priceCents)} · ${escapeHtml(statusLabel(listing.status))}</div>
            </div>
          </div>
        </div>
        <div class="panel-card">
          <h2 class="auth-card-title">可约规则</h2>
          <p class="auth-lead" style="margin:0">可预约日期共 ${Number(config.bookingDays) || groups.length} 天，每时段 ${Number(config.slotMinutes) || '—'} 分钟（${escapeHtml(config.dayStart || '')}–${escapeHtml(config.dayEnd || '')}，${escapeHtml(config.timezone || 'Asia/Shanghai')}）。时段为服务端只读候选，不是锁位，最终以提交时服务端校验为准。</p>
        </div>
        <div class="auth-msg" id="booking-msg"></div>
        <div class="panel-card">
          <div class="field-head"><span class="field-label">预约时段</span><span class="field-hint">必选 · 仅提交服务端 slotStart</span></div>
          <div class="date-chips" id="booking-dates">
            ${groups.map((group) => `<button class="date-chip ${group.dateKey === selectedDate ? 'is-active' : ''}" type="button" data-date="${escapeHtml(group.dateKey)}"><strong>${escapeHtml(group.dateLabel)}</strong><span>${escapeHtml(group.weekdayLabel)}</span></button>`).join('')}
          </div>
          <div class="slot-grid" id="booking-slots"></div>
          <p class="selected-summary" id="booking-slot-summary"></p>
        </div>
        <div class="panel-card">
          <div class="field-head"><span class="field-label">交易地点</span><span class="field-hint">必选 · 仅展示启用地点</span></div>
          <div class="location-list" id="booking-locations">
            ${locations.map((loc) => `<button class="location-chip ${loc.id === selectedLocationId ? 'is-active' : ''}" type="button" data-location="${escapeHtml(loc.id)}">${escapeHtml(loc.name)}</button>`).join('')}
          </div>
          <p class="selected-summary" id="booking-location-summary">已选地点：${escapeHtml(locations[0].name)}</p>
        </div>
        <div class="panel-card">
          <div class="field-head"><span class="field-label">备注</span><span class="field-hint">可选 · 0–100 字 · <span id="booking-note-count">0</span>/100</span></div>
          <textarea class="textarea" id="booking-note" maxlength="100" placeholder="例如：请带上上册（请勿填写手机号等敏感信息）"></textarea>
        </div>
        <p class="field-hint" style="margin:4px 2px 14px">请在校内公共地点当面验书；确认书况无误后再付款。平台不收取任何费用，请勿提前转账或支付定金。</p>
        <button class="btn btn-primary" id="booking-submit" type="button">提交预约</button>
      `;
      const msg = document.getElementById('booking-msg');
      const showMsg = (text, success = false) => {
        msg.textContent = text;
        msg.classList.toggle('is-success', success);
        msg.classList.add('show');
      };
      const slotSummary = document.getElementById('booking-slot-summary');
      const renderSlots = () => {
        const group = groups.find((item) => item.dateKey === selectedDate) || groups[0];
        const slotsBox = document.getElementById('booking-slots');
        slotsBox.innerHTML = group
          ? group.slots
              .map(
                (slot) =>
                  `<button class="slot-chip ${slot.start === selectedSlotStart ? 'is-active' : ''}" type="button" data-slot="${escapeHtml(slot.start)}">${escapeHtml(slot.rangeText)}</button>`,
              )
              .join('')
          : '<div class="empty-inline">当前没有可展示的时段</div>';
        slotsBox.querySelectorAll('[data-slot]').forEach((button) => {
          button.addEventListener('click', () => {
            selectedSlotStart = button.dataset.slot;
            idemKey = null;
            renderSlots();
          });
        });
        const chosen = group?.slots.find((slot) => slot.start === selectedSlotStart);
        slotSummary.textContent = chosen ? `已选时段：${group.dateKey} ${chosen.rangeText}` : '';
      };
      renderSlots();
      box.querySelectorAll('[data-date]').forEach((button) => {
        button.addEventListener('click', () => {
          if (selectedDate === button.dataset.date) return;
          selectedDate = button.dataset.date;
          selectedSlotStart = '';
          idemKey = null;
          box.querySelectorAll('[data-date]').forEach((node) => node.classList.toggle('is-active', node === button));
          renderSlots();
        });
      });
      box.querySelectorAll('[data-location]').forEach((button) => {
        button.addEventListener('click', () => {
          selectedLocationId = button.dataset.location;
          idemKey = null;
          box.querySelectorAll('[data-location]').forEach((node) => node.classList.toggle('is-active', node === button));
          const loc = locations.find((item) => item.id === selectedLocationId);
          document.getElementById('booking-location-summary').textContent = `已选地点：${loc?.name || ''}`;
        });
      });
      const noteInput = document.getElementById('booking-note');
      noteInput.addEventListener('input', () => {
        document.getElementById('booking-note-count').textContent = String(safeLength(noteInput.value));
        idemKey = null;
      });
      const submitButton = document.getElementById('booking-submit');
      submitButton.addEventListener('click', async () => {
        msg.classList.remove('show', 'is-success');
        if (!selectedSlotStart) {
          showMsg('请选择预约时段');
          return;
        }
        if (!selectedLocationId) {
          showMsg('请选择交易地点');
          return;
        }
        const note = noteInput.value.trim();
        if (safeLength(note) > 100) {
          showMsg('备注最多 100 个字符');
          return;
        }
        if (!idemKey) idemKey = uuid();
        submitButton.disabled = true;
        submitButton.textContent = '正在提交…';
        try {
          const result = await api(`/listings/${encodeURIComponent(listingId)}/reservations`, {
            method: 'POST',
            headers: { 'Idempotency-Key': idemKey },
            body: {
              slotStart: selectedSlotStart,
              locationId: selectedLocationId,
              ...(note ? { note } : {}),
            },
          });
          toast('预约已提交，等待卖家确认');
          if (seq === state.renderSeq) {
            navigate(`/reservation/${encodeURIComponent(result.reservation?.id || result.reservationId || '')}`);
          }
        } catch (error) {
          showMsg(error.message || '预约提交失败，请稍后重试');
          submitButton.disabled = false;
          submitButton.textContent = '提交预约';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('booking-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px 0">${stateCard('!', '预约信息加载失败', error.message || '请稍后重试', '重新加载', 'booking-retry')}</div>`;
      document.getElementById('booking-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function renderReservations(seq, route) {
  const role = route.query.get('role') === 'seller' ? 'seller' : 'buyer';
  setShell(
    `${navBar('我的预约', '#/profile')}<div class="page-body" id="reservations-content"><div class="spinner"></div></div>`,
  );
  (async () => {
    try {
      const { data, meta } = await apiEnvelope(`/me/reservations?role=${role}&limit=50`);
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const pendingCount = Number(meta?.pendingCount) || 0;
      const box = document.getElementById('reservations-content');
      if (!box) return;
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">我的预约</h1>
          <p class="auth-lead">以服务端状态为准 · 线下当面验书交易</p>
        </div>
        <div class="role-tabs">
          <a class="role-tab ${role === 'buyer' ? 'is-active' : ''}" href="#/reservations?role=buyer">我发起的</a>
          <a class="role-tab ${role === 'seller' ? 'is-active' : ''}" href="#/reservations?role=seller">我收到的${pendingCount > 0 ? ` <span class="role-count">${pendingCount}</span>` : ''}</a>
        </div>
        ${role === 'seller' && items.length ? `<p class="field-hint" style="margin:10px 2px 0">${pendingCount > 0 ? `待处理 ${pendingCount} 条 · 待确认申请已置顶，请及时接受或拒绝。` : '当前没有待处理的预约申请。'}</p>` : ''}
        ${
          items.length
            ? `<div class="reservation-list">${items
                .map((item) => {
                  const status = item.status || '';
                  const tone =
                    status === 'PENDING_CONFIRMATION'
                      ? 'tag-gold'
                      : status === 'CONFIRMED'
                        ? 'tag-green'
                        : status === 'COMPLETED'
                          ? 'tag-green'
                          : 'tag-gray';
                  return `<a class="res-item ${item.isOverdue ? 'is-overdue' : ''}" href="#/reservation/${encodeURIComponent(item.id)}">
                    <div class="res-item-head">
                      <span class="tag ${tone}">${escapeHtml(reservationStatusLabel(status))}</span>
                      ${status === 'PENDING_CONFIRMATION' && role === 'seller' ? '<span class="tag tag-red">待你处理</span>' : ''}
                      ${item.isOverdue ? '<span class="tag tag-red">已逾期</span>' : ''}
                      <span class="res-item-arrow">查看详情 ›</span>
                    </div>
                    <div class="booking-book">
                      ${miniCover(item.listing)}
                      <div style="min-width:0;flex:1">
                        <div class="booking-book-title">${escapeHtml(item.listing?.title || '关联书目')}</div>
                        <div class="booking-book-meta">${formatPrice(item.listing?.priceCents ?? 0)} · ${escapeHtml(statusLabel(item.listing?.status || ''))}</div>
                        <div class="booking-book-meta" style="margin-top:5px">${role === 'buyer' ? '卖家' : '买家'}：${escapeHtml(item.counterpart?.nickname || '同学')}</div>
                      </div>
                    </div>
                    <div class="res-info-grid">
                      <span>预约时段</span><strong>${escapeHtml(formatSlotRange(item.slotStart, item.slotEnd))}</strong>
                      <span>交易地点</span><span>${escapeHtml(item.locationNameSnapshot || '')}</span>
                      <span>备注</span><span>${escapeHtml(item.note?.trim() || '未填写')}</span>
                      ${item.status === 'PENDING_CONFIRMATION' ? `<span>确认截止</span><span>${escapeHtml(formatDateTime(item.confirmationDeadline))}</span>` : ''}
                    </div>
                  </a>`;
                })
                .join('')}</div>`
            : stateCard(
                '约',
                role === 'buyer' ? '还没有发起预约' : '还没有收到预约申请',
                role === 'buyer' ? '在在售书目详情点击“预约自提”，选择可约时段和校内地点即可发起。' : '当买家预约你的在售书目时，待确认申请会显示在这里。',
                '去逛逛',
                'res-go-home',
              )
        }
      `;
      document.getElementById('res-go-home')?.addEventListener('click', () => navigate('/home'));
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('reservations-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px 0">${stateCard('!', '预约记录加载失败', error.message || '请稍后重试', '重新加载', 'res-retry')}</div>`;
      document.getElementById('res-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function renderReservationDetail(seq, id) {
  if (!id) {
    navigate('/reservations');
    return;
  }
  setShell(`${navBar('预约详情', '#/reservations')}<div class="page-body" id="reservation-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const item = await api(`/reservations/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('reservation-content');
      if (!box) return;
      const status = item.status || '';
      const actions = item.actions || {};
      const reasonText =
        item.cancelReason || item.rejectReason || '';
      const reasonLabelText = item.cancelReason ? '取消原因' : item.rejectReason ? '拒绝原因' : '';
      const historyRows = [
        item.respondedAt ? `<span>卖家处理</span><span>${escapeHtml(formatDateTime(item.respondedAt))}</span>` : '',
        reasonText ? `<span>${reasonLabelText}</span><span>${escapeHtml(reasonText)}</span>` : '',
        item.completedAt ? `<span>完成时间</span><span>${escapeHtml(formatDateTime(item.completedAt))}</span>` : '',
        item.cancelledAt ? `<span>取消方 / 时间</span><span>${escapeHtml(CANCELLED_BY_LABELS[item.cancelledBy] || item.cancelledBy || '')} · ${escapeHtml(formatDateTime(item.cancelledAt))}</span>` : '',
      ].filter(Boolean);
      const actionHtml = [];
      if (actions.canAccept) actionHtml.push('<button class="btn btn-primary" type="button" data-res-action="accept">接受预约</button>');
      if (actions.canReject) actionHtml.push('<button class="btn btn-danger-ghost" type="button" data-res-action="reject">拒绝预约</button>');
      if (actions.canComplete) actionHtml.push('<button class="btn btn-primary" type="button" data-res-action="complete">确认完成交易</button>');
      if (actions.canCancel) actionHtml.push(`<button class="btn btn-danger-ghost" type="button" data-res-action="cancel">${status === 'PENDING_CONFIRMATION' ? '取消申请' : '取消预约'}</button>`);
      if (item.canEnterConversation && item.conversationId) actionHtml.push(`<a class="btn btn-ghost" href="#/chat/${encodeURIComponent(item.conversationId)}">进入会话</a>`);
      box.innerHTML = `
        <div class="panel-card">
          <div class="res-item-head"><span class="tag ${status === 'PENDING_CONFIRMATION' ? 'tag-gold' : status === 'CONFIRMED' || status === 'COMPLETED' ? 'tag-green' : 'tag-gray'}">${escapeHtml(reservationStatusLabel(status))}</span>${status === 'PENDING_CONFIRMATION' ? '<span class="tag tag-red">待卖家处理</span>' : ''}${item.isOverdue ? '<span class="tag tag-red">已逾期</span>' : ''}</div>
          <p class="auth-lead" style="margin-top:10px">${status === 'PENDING_CONFIRMATION' ? '等待卖家确认，卖家接受后进入待交易。' : status === 'CONFIRMED' ? '已接受预约，请按约定时间地点当面交易。' : status === 'COMPLETED' ? '交易已完成。' : status === 'REJECTED' ? '卖家已拒绝本次预约。' : status === 'CANCELLED' ? '预约已取消。' : '该预约已失效。'}</p>
          ${item.isOverdue ? '<p class="field-hint" style="margin-top:8px">待交易预约不会自动回售或失效，只有卖家确认完成或买卖任一方取消才改变状态。</p>' : ''}
        </div>
        <div class="auth-msg" id="res-msg"></div>
        <div class="panel-card">
          <a class="booking-book" href="#/detail/${encodeURIComponent(item.listing?.id || '')}">
            ${miniCover(item.listing)}
            <div style="min-width:0;flex:1"><div class="booking-book-title">${escapeHtml(item.listing?.title || '关联书目')}</div><div class="booking-book-meta">${formatPrice(item.listing?.priceCents ?? 0)} · ${escapeHtml(statusLabel(item.listing?.status || ''))}</div></div>
            <span class="field-hint">查看书目 ›</span>
          </a>
          <p class="field-hint" style="margin-top:10px">对方：${escapeHtml(item.counterpart?.nickname || '同学')}</p>
        </div>
        <div class="panel-card res-info-grid">
          <span>预约时段</span><strong>${escapeHtml(formatSlotRange(item.slotStart, item.slotEnd))}</strong>
          <span>交易地点</span><span>${escapeHtml(item.locationNameSnapshot || '')}</span>
          <span>备注</span><span>${escapeHtml(item.note?.trim() || '未填写')}</span>
          <span>提交时间</span><span>${escapeHtml(formatDateTime(item.createdAt))}</span>
          ${status === 'PENDING_CONFIRMATION' ? `<span>确认截止</span><span>${escapeHtml(formatDateTime(item.confirmationDeadline))}</span>` : ''}
          <span>状态更新</span><span>${escapeHtml(formatDateTime(item.updatedAt))}</span>
        </div>
        ${historyRows.length ? `<div class="panel-card res-info-grid"><h2 class="auth-card-title" style="grid-column:1/-1;margin:0">处理记录</h2>${historyRows.join('')}</div>` : ''}
        <div class="panel-card">
          <h2 class="auth-card-title">可执行操作</h2>
          ${actionHtml.length ? `<div class="detail-actions" style="padding:0;flex-wrap:wrap">${actionHtml.join('')}</div>` : '<p class="field-hint">当前服务端未授予可执行操作，仅可回看记录。</p>'}
        </div>
        <p class="field-hint" style="margin:6px 2px 0">请在校内公共地点当面验书；确认书况无误后再付款。平台不收取任何费用，请勿提前转账或支付定金。</p>
      `;
      const runAction = async (action, reason = '') => {
        const pathMap = { accept: 'accept', reject: 'reject', cancel: 'cancel', complete: 'complete' };
        const bodyMap = { reject: reason ? { reason } : undefined, cancel: reason ? { reason } : undefined };
        await api(`/reservations/${encodeURIComponent(id)}/${pathMap[action]}`, {
          method: 'POST',
          ...(bodyMap[action] ? { body: bodyMap[action] } : {}),
        });
        const successMap = {
          accept: '已接受预约，当前为待交易',
          reject: '已拒绝预约，书目已恢复在售',
          cancel: '预约已取消',
          complete: '已确认完成交易',
        };
        toast(successMap[action] || '操作成功');
        renderRoute();
      };
      box.querySelectorAll('[data-res-action]').forEach((button) => {
        button.addEventListener('click', () => {
          const action = button.dataset.resAction;
          if (action === 'accept') {
            openActionModal({
              title: '接受预约？',
              message: '接受后预约进入待交易，书目将标记为已预约。请按约定时间地点当面交易，确认接受吗？',
              confirmText: '接受',
              onConfirm: () => runAction('accept'),
            });
          } else if (action === 'complete') {
            openActionModal({
              title: '确认完成交易？',
              message: '确认后预约标记为已完成、书目变为已售出，成交数增加且不可再取消或恢复。',
              confirmText: '确认完成',
              onConfirm: () => runAction('complete'),
            });
          } else if (action === 'reject') {
            openActionModal({
              title: '拒绝预约',
              message: '拒绝后本次申请结束，书目恢复在售。可填写拒绝原因（0–100 字）。',
              placeholder: '拒绝原因（可选，最多 100 个字符）',
              showInput: true,
              inputMax: 100,
              confirmText: '拒绝',
              onConfirm: (reason) => runAction('reject', reason),
            });
          } else if (action === 'cancel') {
            openActionModal({
              title: status === 'PENDING_CONFIRMATION' ? '取消申请' : '取消预约',
              message: '取消后预约结束，书目按服务端状态恢复在售。可填写取消原因（0–100 字）。',
              placeholder: '取消原因（可选，最多 100 个字符）',
              showInput: true,
              inputMax: 100,
              confirmText: status === 'PENDING_CONFIRMATION' ? '确认取消' : '确认取消',
              onConfirm: (reason) => runAction('cancel', reason),
            });
          }
        });
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('reservation-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px 0">${stateCard('!', '预约详情加载失败', error.message || '请稍后重试', '返回我的预约', 'resd-back')}</div>`;
      document.getElementById('resd-back')?.addEventListener('click', () => navigate('/reservations'));
    }
  })();
}

/* ---------- Enforcement & appeals ---------- */

function appealIsPending(appeal) {
  return appeal && (appeal.status === 'SUBMITTED' || appeal.status === 'UNDER_REVIEW');
}

function enforcementCanAppeal(item) {
  return item.status === 'ACTIVE' && !appealIsPending(item.latestAppeal);
}

function renderAppealCard(appeal) {
  if (!appeal) return '<p class="field-hint">尚未提交申诉。</p>';
  return `<div class="appeal-box">
    <div class="record-head"><span class="tag ${appeal.status === 'ACCEPTED' ? 'tag-green' : appeal.status === 'REJECTED' ? 'tag-red' : 'tag-gold'}">${escapeHtml(APPEAL_STATUS_LABELS[appeal.status] || appeal.status)}</span><span class="muted" style="font-size:11px">${escapeHtml(SCAN_STATUS_LABELS[appeal.scanStatus] || appeal.scanStatus)}</span></div>
    <p class="record-line">受理编号：${escapeHtml(appeal.id)}</p>
    <p class="record-line">提交时间：${escapeHtml(formatDateTime(appeal.createdAt))}</p>
    <p class="record-line">申诉说明：${escapeHtml(appeal.statement)}</p>
    ${Array.isArray(appeal.evidenceRefs) && appeal.evidenceRefs.length ? `<p class="record-line">文本证据引用：${appeal.evidenceRefs.map((ref) => escapeHtml(ref)).join('；')}</p>` : ''}
    <p class="record-line">复核状态 / 说明：${escapeHtml(appeal.decidedAt ? formatDateTime(appeal.decidedAt) : '尚未复核')} · ${escapeHtml((appeal.decisionNote || '').trim() || '尚未复核')}</p>
    ${appeal.resultingStatus ? `<p class="record-line">恢复结果：${escapeHtml(RESTORATION_LABELS[appeal.resultingStatus] || appeal.resultingStatus)}</p>` : ''}
  </div>`;
}

function renderEnforcement(seq, route) {
  const id = route.params[0] ? decodeURIComponent(route.params[0]) : '';
  if (id) {
    renderEnforcementDetail(seq, id);
    return;
  }
  setShell(`${navBar('处置记录与申诉', '#/profile')}<div class="page-body" id="enforcement-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const data = await api('/me/enforcement-cases?limit=50');
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const box = document.getElementById('enforcement-content');
      if (!box) return;
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">处置记录与申诉</h1>
          <p class="auth-lead">处置记录只读展示；申诉期间处置继续生效，不恢复展示，结果只以运营人工复核为准。</p>
        </div>
        ${
          items.length
            ? `<div class="record-list">${items
                .map((item) => {
                  const appeal = item.latestAppeal;
                  return `<a class="record-card fade-in" href="#/enforcement/${encodeURIComponent(item.id)}">
                    <div class="record-head"><span class="tag ${item.caseType === 'PERMANENT_REMOVE' ? 'tag-red' : 'tag-gold'}">${escapeHtml(CASE_TYPE_LABELS[item.caseType] || item.caseType)}</span><span class="tag ${item.status === 'ACTIVE' ? 'tag-gray' : 'tag-green'}">${escapeHtml(CASE_STATUS_LABELS[item.status] || item.status)}</span></div>
                    <p class="record-title">${escapeHtml(item.listing?.title || '关联书目')}</p>
                    <p class="record-meta">${escapeHtml(formatDateTime(item.createdAt))} · 处置原因：${escapeHtml(reasonLabel(item.reasonCode))}</p>
                    <p class="record-line">${escapeHtml(item.reasonDetail || '')}</p>
                    <p class="record-meta">${appeal ? `最新申诉：${escapeHtml(APPEAL_STATUS_LABELS[appeal.status] || appeal.status)}` : '尚未申诉'} <span style="float:right;color:var(--ink);font-weight:600">查看记录与申诉 ›</span></p>
                  </a>`;
                })
                .join('')}</div>`
            : stateCard('处', '暂无处置记录', '若书目被强制下架或永久移除，记录会长期保留在此并可提交申诉。', '返回我的', 'enf-back')
        }
      `;
      document.getElementById('enf-back')?.addEventListener('click', () => navigate('/profile'));
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('enforcement-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px 0">${stateCard('!', '处置记录加载失败', error.message || '请稍后重试', '重新加载', 'enf-retry')}</div>`;
      document.getElementById('enf-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function renderEnforcementDetail(seq, id) {
  setShell(`${navBar('处置与申诉详情', '#/enforcement')}<div class="page-body" id="enforcement-detail-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const item = await api(`/me/enforcement-cases/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('enforcement-detail-content');
      if (!box) return;
      const canAppeal = enforcementCanAppeal(item);
      const blocked = !canAppeal
        ? item.status !== 'ACTIVE'
          ? '处置已撤销，无需再次申诉'
          : '已有未决申诉，请等待运营人工复核，不会重复创建'
        : '';
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">处置与申诉详情</h1>
          <p class="auth-lead">处置记录只读展示；申诉期间处置继续生效，不恢复展示。</p>
        </div>
        <div class="auth-msg" id="enf-msg"></div>
        <div class="panel-card">
          <div class="record-head"><span class="tag ${item.caseType === 'PERMANENT_REMOVE' ? 'tag-red' : 'tag-gold'}">${escapeHtml(CASE_TYPE_LABELS[item.caseType] || item.caseType)}</span><span class="tag ${item.status === 'ACTIVE' ? 'tag-gray' : 'tag-green'}">${escapeHtml(CASE_STATUS_LABELS[item.status] || item.status)}</span></div>
          <p class="record-title">${escapeHtml(item.listing?.title || '关联书目')}</p>
          <p class="record-meta">${formatPrice(item.listing?.priceCents ?? 0)} · 书目当前状态：${escapeHtml(statusLabel(item.listing?.status || 'REMOVED'))}</p>
          <div class="res-info-grid" style="margin-top:12px">
            <span>处置原因类别</span><span>${escapeHtml(reasonLabel(item.reasonCode))}</span>
            <span>具体原因</span><span>${escapeHtml(item.reasonDetail || '')}</span>
            <span>规则依据</span><span>${escapeHtml(item.ruleBasis || '')}</span>
            <span>处置时间</span><span>${escapeHtml(formatDateTime(item.createdAt))}</span>
            ${Array.isArray(item.evidenceRefs) && item.evidenceRefs.length ? `<span>证据文本引用</span><span>${item.evidenceRefs.map((ref) => escapeHtml(ref)).join('；')}</span>` : ''}
            ${item.revokedAt ? `<span>撤销时间 / 恢复结果</span><span>${escapeHtml(formatDateTime(item.revokedAt))} · ${escapeHtml(RESTORATION_LABELS[item.restorationStatus] || '—')}</span>` : ''}
          </div>
          <p class="field-hint" style="margin-top:10px">证据仅支持只读文本引用，不上传附件；卖家不能自行编辑、重新上架或删除被处置书目。</p>
        </div>
        <div class="panel-card">
          <h2 class="auth-card-title">最新申诉</h2>
          ${renderAppealCard(item.latestAppeal)}
        </div>
        <div class="panel-card">
          <h2 class="auth-card-title">提交申诉</h2>
          ${
            canAppeal
              ? `<p class="field-hint" style="margin:0 0 10px">说明需为 1–2000 字；证据为可选文本引用，每行一条、最多 10 条、每条最多 500 字。同一处置单存在未决申诉时不能重复提交。</p>
                 <label class="field"><span class="field-label">申诉说明 <small id="appeal-count">0/2000</small></span><textarea class="textarea" id="appeal-statement" maxlength="2000" placeholder="请具体说明申诉理由与事实（纯文本）"></textarea></label>
                 <label class="field"><span class="field-label">文本证据引用（可选）</span><textarea class="textarea" id="appeal-evidence" maxlength="5000" placeholder="例如：聊天记录截图编号或书目版本信息；每行一条，不上传附件"></textarea></label>
                 <button class="btn btn-primary" id="appeal-submit" type="button">提交申诉（处置继续生效）</button>`
              : `<p class="field-hint" style="margin:0">${escapeHtml(blocked || '当前不可提交申诉')}</p>`
          }
        </div>
      `;
      if (!canAppeal) return;
      const msg = document.getElementById('enf-msg');
      const statementInput = document.getElementById('appeal-statement');
      const evidenceInput = document.getElementById('appeal-evidence');
      const countEl = document.getElementById('appeal-count');
      const submitButton = document.getElementById('appeal-submit');
      statementInput.addEventListener('input', () => {
        countEl.textContent = `${safeLength(statementInput.value)}/2000`;
      });
      submitButton.addEventListener('click', async () => {
        msg.classList.remove('show', 'is-success');
        const statement = statementInput.value.trim();
        const len = safeLength(statement);
        if (len < 1 || len > 2000) {
          msg.textContent = '申诉说明需为 1–2000 个字符';
          msg.classList.add('show');
          return;
        }
        const refs = evidenceInput.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (refs.length > 10 || refs.some((item) => safeLength(item) > 500)) {
          msg.textContent = '文本证据引用最多 10 条，每条最多 500 字';
          msg.classList.add('show');
          return;
        }
        submitButton.disabled = true;
        submitButton.textContent = '正在提交…';
        try {
          await api(`/enforcement-cases/${encodeURIComponent(id)}/appeals`, {
            method: 'POST',
            body: { statement, ...(refs.length ? { evidenceRefs: refs } : {}) },
          });
          toast('申诉已提交，等待运营人工复核');
          if (seq === state.renderSeq) renderRoute();
        } catch (error) {
          msg.textContent = error.message || '申诉提交失败，请稍后重试';
          msg.classList.add('show');
          submitButton.disabled = false;
          submitButton.textContent = '提交申诉（处置继续生效）';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('enforcement-detail-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px 0">${stateCard('!', '处置记录加载失败', error.message || '请稍后重试', '返回列表', 'enf-detail-back')}</div>`;
      document.getElementById('enf-detail-back')?.addEventListener('click', () => navigate('/enforcement'));
    }
  })();
}

function renderMyAppeals(seq) {
  setShell(`${navBar('我的申诉', '#/profile')}<div class="page-body" id="my-appeals-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const data = await api('/me/appeals?limit=50');
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const box = document.getElementById('my-appeals-content');
      if (!box) return;
      box.innerHTML = `
        <div class="auth-hero"><h1 class="auth-title">我的申诉</h1><p class="auth-lead">只展示你本人对处置记录提交的申诉及复核结果。</p></div>
        ${
          items.length
            ? `<div class="record-list">${items
                .map(
                  (appeal) => `<div class="record-card fade-in">
                    <div class="record-head"><span class="tag ${appeal.status === 'ACCEPTED' ? 'tag-green' : appeal.status === 'REJECTED' ? 'tag-red' : 'tag-gold'}">${escapeHtml(APPEAL_STATUS_LABELS[appeal.status] || appeal.status)}</span><span class="muted" style="font-size:11px">${escapeHtml(formatDateTime(appeal.createdAt))}</span></div>
                    <p class="record-title">${escapeHtml(appeal.listing?.title || appeal.case?.listingId || '关联书目')}</p>
                    <p class="record-line">处置类型：${escapeHtml(CASE_TYPE_LABELS[appeal.case?.caseType] || appeal.case?.caseType || '—')} · 原因：${escapeHtml(reasonLabel(appeal.case?.reasonCode))}</p>
                    <p class="record-line">申诉说明：${escapeHtml(appeal.statement)}</p>
                    ${Array.isArray(appeal.evidenceRefs) && appeal.evidenceRefs.length ? `<p class="record-line">文本证据引用：${appeal.evidenceRefs.map((ref) => escapeHtml(ref)).join('；')}</p>` : ''}
                    <p class="record-line">复核状态 / 说明：${escapeHtml(appeal.decidedAt ? formatDateTime(appeal.decidedAt) : '尚未复核')} · ${escapeHtml((appeal.decisionNote || '').trim() || '尚未复核')}</p>
                    ${appeal.resultingStatus ? `<p class="record-line">恢复结果：${escapeHtml(RESTORATION_LABELS[appeal.resultingStatus] || appeal.resultingStatus)}</p>` : ''}
                    <p class="record-meta">受理编号：${escapeHtml(appeal.id)}</p>
                  </div>`,
                )
                .join('')}</div>`
            : stateCard('诉', '还没有提交过申诉', '若书目被处置，可在“处置记录与申诉”中查看详情并提交申诉。', '查看处置记录', 'ma-go-enf')
        }
      `;
      document.getElementById('ma-go-enf')?.addEventListener('click', () => navigate('/enforcement'));
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('my-appeals-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px 0">${stateCard('!', '申诉记录加载失败', error.message || '请稍后重试', '重新加载', 'ma-retry')}</div>`;
      document.getElementById('ma-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

/* ---------- Profile ---------- */

function myListingRow(item) {
  const below = item.priceCents < item.originalPriceCents;
  const status = item.status || '';
  return `<a class="my-listing" href="#/detail/${encodeURIComponent(item.id)}">
    ${miniCover(item)}
    <div class="my-listing-main">
      <p class="my-listing-title">${escapeHtml(item.title)}</p>
      <div class="my-listing-meta">
        <span class="my-listing-price">${formatPrice(item.priceCents)}</span>
        ${below ? `<span style="color: var(--muted); text-decoration: line-through">${formatPrice(item.originalPriceCents)}</span>` : ''}
        <span class="status-chip ${status !== 'ON_SALE' ? 'off' : ''}">${escapeHtml(statusLabel(status))}</span>
      </div>
    </div>
  </a>`;
}

function renderProfile(seq) {
  setShell(
    `${navBar('我的')}<div id="profile-content"><div class="spinner"></div></div>`,
    'profile',
  );
  (async () => {
    try {
      const [me, mine, sellerReservations] = await Promise.all([
        api('/me'),
        api('/me/listings?limit=20'),
        apiEnvelope('/me/reservations?role=seller&limit=1').catch(() => null),
      ]);
      if (seq !== state.renderSeq) return;
      state.me = me;
      const listings = Array.isArray(mine?.items) ? mine.items : [];
      const pendingCount = Number(sellerReservations?.meta?.pendingCount) || 0;
      const box = document.getElementById('profile-content');
      if (!box) return;
      const verifiedLabel =
        me.campusVerificationStatus === 'VERIFIED' ? '本校已认证' : '待认证';
      box.innerHTML = `
        <section class="profile-hero fade-in">
          <div class="profile-main">
            <div class="profile-avatar">${avatarInner(me.avatarKey, me.nickname)}</div>
            <div>
              <h1 class="profile-name">${escapeHtml(me.nickname || '同学')}</h1>
              <div class="profile-sub"><a href="#/verification" style="color:inherit;text-decoration:underline">${escapeHtml(me.studentIdMasked || '演示账号')} · ${escapeHtml(verifiedLabel)}</a></div>
            </div>
          </div>
          <div class="profile-stats">
            <div class="stat-box"><strong>${Number(me.onSaleCount) || 0}</strong><span>在售旧书</span></div>
            <div class="stat-box"><strong>${Number(me.completedDeals) || 0}</strong><span>累计成交</span></div>
            <div class="stat-box"><strong>${pendingCount}</strong><span>待处理预约</span></div>
          </div>
        </section>
        <div class="profile-body">
          ${me.status === 'BANNED' ? '<div class="banned-banner">账号当前为只读状态，可查看本人记录与申诉，暂不能发布、留言或预约。是否解封由运营人工决定，申诉不会自动解封或恢复书目。</div>' : ''}
          <div class="task-grid">
            <a class="task-block" href="#/my-listings">
              <strong>我的发布</strong>
              <span>${Number(me.onSaleCount) > 0 ? `${Number(me.onSaleCount)} 本在售 · 全部 ${listings.length} 本` : `共 ${listings.length} 本 · 查看全部状态`}</span>
            </a>
            <a class="task-block" href="#/reservations?role=buyer">
              <strong>我的预约</strong>
              <span>我发起的预约申请</span>
            </a>
            <a class="task-block" href="#/reservations?role=seller">
              <strong>收到的预约</strong>
              <span>${pendingCount > 0 ? `${pendingCount} 个待确认 · 去处理` : '查看收到的预约申请'}</span>
            </a>
            <a class="task-block" href="#/publish">
              <strong>发布旧书</strong>
              <span>让闲置旧书遇见下一位同学</span>
            </a>
          </div>

          <div class="group-title">记录与帮助</div>
          <div class="group-list">
            <a class="group-row" href="#/enforcement">
              <span class="row-icon">处</span><span class="row-main">处置记录与申诉</span><span class="row-arrow">›</span>
            </a>
            <a class="group-row" href="#/my-appeals">
              <span class="row-icon">诉</span><span class="row-main">我的申诉</span><span class="row-arrow">›</span>
            </a>
            <a class="group-row" href="#/my-reports">
              <span class="row-icon">报</span><span class="row-main">我的举报</span><span class="row-arrow">›</span>
            </a>
            <a class="group-row" href="#/info?topic=safety">
              <span class="row-icon">安</span><span class="row-main">交易安全须知<span class="row-sub">当面验书再付款，平台不代收货款或定金</span></span><span class="row-arrow">›</span>
            </a>
            <a class="group-row" href="#/info?topic=privacy">
              <span class="row-icon">隐</span><span class="row-main">隐私政策</span><span class="row-arrow">›</span>
            </a>
          </div>

          <div class="group-title">账号</div>
          <div class="group-list">
            <a class="group-row" href="#/profile-edit">
              <span class="row-icon">人</span><span class="row-main">个人资料</span><span class="row-arrow">›</span>
            </a>
            <a class="group-row" href="#/change-password">
              <span class="row-icon">密</span><span class="row-main">修改密码</span><span class="row-arrow">›</span>
            </a>
            <a class="group-row" href="#/verification">
              <span class="row-icon">认</span><span class="row-main">校内认证<span class="row-sub">${escapeHtml(verifiedLabel)}</span></span><span class="row-arrow">›</span>
            </a>
            <a class="group-row" href="#/info?topic=about">
              <span class="row-icon">书</span><span class="row-main">关于书巷</span><span class="row-arrow">›</span>
            </a>
          </div>

          <div class="profile-actions">
            <a class="btn btn-primary" href="#/publish">发布旧书</a>
            <button class="btn btn-danger-ghost" type="button" id="logout-button">退出登录</button>
          </div>
        </div>
      `;
      document.getElementById('logout-button')?.addEventListener('click', logout);
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('profile-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '个人信息加载失败', error.message || '请稍后重试', '重新加载', 'profile-retry')}</div>`;
      document.getElementById('profile-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

async function logout() {
  try {
    if (state.token) {
      await api('/auth/logout', { method: 'POST' });
    }
  } catch {
    /* ignore logout transport errors */
  }
  clearSession();
  clearObjectUrls();
  navigate('/login');
}

/* ---------- Shared helpers for full-feature pages ---------- */

function safeLength(value) {
  return Array.from(String(value ?? '')).length;
}

function passwordRuleError(password, studentId) {
  const text = String(password ?? '');
  const length = safeLength(text);
  if (length < 8 || length > 20 || !/[A-Za-z]/.test(text) || !/[0-9]/.test(text)) {
    return '密码为 8–20 位字母与数字组合';
  }
  if (studentId && text.toUpperCase() === String(studentId).toUpperCase()) {
    return '密码不能与学号相同';
  }
  return '';
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  const d = new Date(ms + 8 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())}`;
}

const AVATAR_PRESETS = {
  avatar_default: { label: '素纸', glyph: '书' },
  avatar_leaf: { label: '松叶', glyph: '叶' },
  avatar_sun: { label: '暖阳', glyph: '阳' },
};

function avatarInner(avatarKey, nickname) {
  const uploaded = imageUrlFor(avatarKey);
  if (uploaded) {
    return `<img src="${escapeHtml(uploaded)}" alt="" />`;
  }
  const preset = AVATAR_PRESETS[avatarKey];
  return escapeHtml(preset ? preset.glyph : firstChar(nickname));
}

function openTextModal(title, paragraphs) {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
    <h2 class="modal-title">${escapeHtml(title)}</h2>
    <div class="modal-copy">${paragraphs.map((p) => `<p style="margin:0 0 8px">${escapeHtml(p)}</p>`).join('')}</div>
    <div class="modal-actions"><button class="btn btn-primary" type="button" data-modal-close>知道了</button></div>
  </div>`;
  document.body.appendChild(mask);
  mask.querySelector('[data-modal-close]')?.addEventListener('click', () => mask.remove());
  mask.addEventListener('click', (event) => {
    if (event.target === mask) mask.remove();
  });
}

function openActionModal({ title, message = '', placeholder = '', confirmText = '确认', showInput = false, inputMax = 100, onConfirm }) {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
    <h2 class="modal-title">${escapeHtml(title)}</h2>
    ${message ? `<p class="modal-copy">${escapeHtml(message)}</p>` : ''}
    ${showInput ? `<textarea class="textarea" id="modal-input" maxlength="${inputMax}" placeholder="${escapeHtml(placeholder)}"></textarea>` : ''}
    <p class="field-error" id="modal-error"></p>
    <div class="modal-actions">
      <button class="btn btn-ghost" type="button" data-modal-cancel>再想想</button>
      <button class="btn btn-primary" type="button" data-modal-confirm>${escapeHtml(confirmText)}</button>
    </div>
  </div>`;
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.querySelector('[data-modal-cancel]')?.addEventListener('click', close);
  mask.addEventListener('click', (event) => {
    if (event.target === mask) close();
  });
  const confirmButton = mask.querySelector('[data-modal-confirm]');
  confirmButton?.addEventListener('click', async () => {
    const input = mask.querySelector('#modal-input');
    const value = input ? input.value.trim() : '';
    if (input && value.length > inputMax) {
      const errorEl = mask.querySelector('#modal-error');
      if (errorEl) {
        errorEl.textContent = `最多 ${inputMax} 个字符`;
        errorEl.classList.add('show');
      }
      return;
    }
    confirmButton.disabled = true;
    confirmButton.textContent = '处理中…';
    try {
      await onConfirm(value);
      close();
    } catch (error) {
      const errorEl = mask.querySelector('#modal-error');
      if (errorEl) {
        errorEl.textContent = error.message || '操作失败，请重试';
        errorEl.classList.add('show');
      }
      confirmButton.disabled = false;
      confirmButton.textContent = confirmText;
    }
  });
}

/* ---------- Register / forgot password / verification ---------- */

function renderRegister(seq) {
  setShell(`${navBar('注册账号', '#/login')}<div class="page-body auth-page" id="register-content"></div>`);
  const content = document.getElementById('register-content');
  let ticket = '';
  let verifiedId = '';
  let selectedAvatar = 'avatar_default';

  const renderStepOne = () => {
    content.innerHTML = `
      <div class="auth-hero">
        <h1 class="auth-title">创建账号</h1>
        <p class="auth-lead">仅限本校在册学生 · 学号只用于身份核验，不会公开展示</p>
      </div>
      <div class="field-hint" style="margin:0 0 10px">第 1 步 / 共 2 步 · 核验学号</div>
      <div class="auth-msg" id="reg-msg"></div>
      <form class="auth-card" id="reg-step1" novalidate>
        <label class="field">
          <span class="field-label">学号</span>
          <input class="input" id="reg-student-id" inputmode="text" autocomplete="username" maxlength="20" placeholder="请输入学号" />
        </label>
        <button class="btn btn-primary" id="reg-next" type="submit">下一步</button>
      </form>
      <div class="auth-footer-links"><span>已有账号？</span><a class="link" href="#/login">直接登录</a></div>
      <div class="auth-footer-links" style="justify-content:center"><a class="link" href="#/forgot-password">忘记密码？</a></div>
    `;
    const form = document.getElementById('reg-step1');
    const input = document.getElementById('reg-student-id');
    const button = document.getElementById('reg-next');
    const msg = document.getElementById('reg-msg');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const studentId = input.value.trim();
      msg.classList.remove('show', 'is-success');
      if (!/^[A-Za-z0-9]{4,20}$/.test(studentId)) {
        msg.textContent = '请输入正确的学号';
        msg.classList.add('show');
        return;
      }
      button.disabled = true;
      button.textContent = '正在核验…';
      try {
        const result = await api('/auth/student-verify', {
          method: 'POST',
          auth: false,
          body: { studentId },
        });
        ticket = result.ticket;
        verifiedId = studentId;
        renderStepTwo();
      } catch (error) {
        msg.textContent = error.message || '核验服务暂时不可用，请稍后再试';
        msg.classList.add('show');
        button.disabled = false;
        button.textContent = '下一步';
      }
    });
  };

  const renderStepTwo = () => {
    const presetButtons = Object.entries(AVATAR_PRESETS)
      .map(
        ([key, meta]) => `<div class="avatar-choice ${key === selectedAvatar ? 'is-active' : ''}" data-preset="${key}" role="button" tabindex="0">
          <span class="avatar-sm">${escapeHtml(meta.glyph)}</span><span>${escapeHtml(meta.label)}</span>
        </div>`,
      )
      .join('');
    content.innerHTML = `
      <div class="auth-hero">
        <h1 class="auth-title">设置账号</h1>
        <p class="auth-lead">已通过本校学号核验 · ${escapeHtml(verifiedId)}</p>
      </div>
      <div class="field-hint" style="margin:0 0 10px">第 2 步 / 共 2 步 · 设置登录信息</div>
      <div class="auth-msg" id="reg-msg"></div>
      <form class="auth-card" id="reg-step2" novalidate>
        <label class="field">
          <span class="field-label">密码</span>
          <input class="input" id="reg-password" type="password" autocomplete="new-password" maxlength="20" placeholder="8–20 位字母与数字组合" />
          <p class="field-hint">8–20 位，需同时包含字母与数字，不能与学号相同</p>
        </label>
        <label class="field">
          <span class="field-label">确认密码</span>
          <input class="input" id="reg-confirm" type="password" autocomplete="new-password" maxlength="20" placeholder="再次输入密码" />
        </label>
        <label class="field">
          <span class="field-label">公开昵称（选填）</span>
          <input class="input" id="reg-nickname" maxlength="12" placeholder="2–12 个字，不填将自动生成" />
        </label>
        <div class="field">
          <span class="field-label">预设头像</span>
          <div class="avatar-choices" id="reg-avatar-choices">${presetButtons}</div>
        </div>
        <label class="checkbox-row">
          <input type="checkbox" id="reg-agree" />
          <span>我已阅读并同意 <span class="link" id="reg-terms">《用户协议》</span> 与 <span class="link" id="reg-privacy">《隐私政策》</span></span>
        </label>
        <button class="btn btn-primary" id="reg-submit" type="submit" style="margin-top:14px">完成注册并进入书巷</button>
      </form>
      <button class="btn btn-ghost" type="button" id="reg-reset" style="margin-top:12px;width:100%">重新填写学号</button>
      <div class="auth-footer-links"><span>已有账号？</span><a class="link" href="#/login">直接登录</a></div>
    `;
    const form = document.getElementById('reg-step2');
    const msg = document.getElementById('reg-msg');
    const button = document.getElementById('reg-submit');
    const showMsg = (text) => {
      msg.textContent = text;
      msg.classList.add('show');
      msg.classList.remove('is-success');
    };
    content.querySelectorAll('[data-preset]').forEach((el) => {
      const choose = () => {
        selectedAvatar = el.dataset.preset;
        content.querySelectorAll('.avatar-choice').forEach((node) => {
          node.classList.toggle('is-active', node === el);
        });
      };
      el.addEventListener('click', choose);
      el.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          choose();
        }
      });
    });
    document.getElementById('reg-terms')?.addEventListener('click', () => {
      openTextModal('用户协议', [
        '欢迎使用书巷。书巷是面向本校学生的二手书流转演示平台。',
        '请使用真实、合法的身份信息发布与交流，不得发布违禁书刊、虚假信息或实施诈骗、骚扰等行为。',
        '平台不代收货款或定金，建议在校内公共场所当面验书后再交易。',
      ]);
    });
    document.getElementById('reg-privacy')?.addEventListener('click', () => {
      openTextModal('隐私政策', [
        '学号仅用于校内身份核验，只保存 HMAC 摘要与脱敏展示形式，不会公开完整学号。',
        '昵称、头像、发布的二手书信息与站内消息会在平台内展示或保存，用于提供交易与沟通功能。',
        '本演示环境仅用于功能展示，请勿填写真实敏感个人信息。',
      ]);
    });
    document.getElementById('reg-reset')?.addEventListener('click', () => {
      ticket = '';
      verifiedId = '';
      renderStepOne();
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const password = document.getElementById('reg-password').value;
      const confirmPassword = document.getElementById('reg-confirm').value;
      const nickname = document.getElementById('reg-nickname').value.trim();
      const agreeTerms = document.getElementById('reg-agree').checked;
      msg.classList.remove('show', 'is-success');
      const passwordError = passwordRuleError(password, verifiedId);
      if (passwordError) {
        showMsg(passwordError);
        return;
      }
      if (password !== confirmPassword) {
        showMsg('两次输入的密码不一致');
        return;
      }
      if (nickname && (safeLength(nickname) < 2 || safeLength(nickname) > 12)) {
        showMsg('昵称需为 2–12 个字');
        return;
      }
      if (!agreeTerms) {
        showMsg('请先阅读并同意《用户协议》与《隐私政策》');
        return;
      }
      button.disabled = true;
      button.textContent = '正在创建账号…';
      try {
        const result = await api('/auth/register', {
          method: 'POST',
          auth: false,
          body: {
            verificationTicket: ticket,
            password,
            confirmPassword,
            ...(nickname ? { nickname } : {}),
            avatarKey: selectedAvatar,
            agreeTerms: true,
          },
        });
        state.token = result.token;
        state.me = result.user;
        state.totalUnread = 0;
        saveToken(result.token);
        toast('注册成功，欢迎来到书巷');
        if (seq === state.renderSeq) navigate('/home');
      } catch (error) {
        showMsg(error.message || '注册失败，请稍后重试');
        button.disabled = false;
        button.textContent = '完成注册并进入书巷';
      }
    });
  };

  renderStepOne();
}

function renderForgotPassword() {
  setShell(`
    ${navBar('找回密码', '#/login')}
    <div class="page-body">
      <div class="auth-hero">
        <h1 class="auth-title">找回密码</h1>
        <p class="auth-lead">当前版本需要通过校内运营人工核验后重置密码。</p>
      </div>
      <div class="info-card">
        <h3>需要准备什么</h3>
        <ol class="info-steps">
          <li>本人学生证或校园卡（仅用于当面核验，不拍照留存）。</li>
          <li>注册时使用的学号；如记得昵称可一并告知，便于快速定位账号。</li>
          <li>运营不会向你索要原密码、验证码或要求转账；核验项不使用公开可见的生日、姓名拼音。</li>
        </ol>
      </div>
      <div class="info-card">
        <h3>后续方式</h3>
        <p>微信绑定或手机号验证找回将作为账号辅助能力在后续版本开放；开放后仍以学号 + 密码为主，不强制绑定手机号。</p>
      </div>
      <a class="btn btn-primary" href="#/login" style="margin-top:18px">返回登录</a>
    </div>
  `);
}

const VERIFICATION_LABELS = {
  UNVERIFIED: '未认证',
  PENDING: '待核验',
  VERIFIED: '已认证',
  REJECTED: '未通过',
};

function renderVerification(seq) {
  setShell(`${navBar('校内认证', '#/profile')}<div class="page-body" id="verification-content"><div class="spinner"></div></div>`);
  const load = async () => {
    try {
      const me = await api('/me');
      state.me = me;
      if (me.campusVerificationStatus === 'VERIFIED') {
        toast('已完成校内认证');
        if (seq === state.renderSeq) navigate('/home');
        return;
      }
      let status = null;
      try {
        status = await api('/verification/status');
      } catch {
        status = null;
      }
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('verification-content');
      if (!box) return;
      const label = VERIFICATION_LABELS[me.campusVerificationStatus] || '未认证';
      const latest = status?.latest;
      const driver = status?.driver || 'manual';
      const pending = me.campusVerificationStatus === 'PENDING';
      const statusClass = label === '未通过' ? 'tag-red' : 'tag-gold';
      let actionHtml = '';
      if (driver === 'invite' && !pending) {
        actionHtml = `<form class="auth-card" id="verify-invite-form">
          <h2 class="auth-card-title">邀请码认证</h2>
          <label class="field"><span class="field-label">邀请码</span><input class="input" id="verify-invite-code" maxlength="128" placeholder="请输入运营提供的邀请码" /></label>
          <button class="btn btn-primary" type="submit" id="verify-invite-submit">提交邀请码</button>
        </form>`;
      } else if (!pending) {
        actionHtml = `<form class="auth-card" id="verify-submit-form">
          <h2 class="auth-card-title">提交人工复核</h2>
          <label class="field"><span class="field-label">认证说明</span><textarea class="textarea" id="verify-statement" maxlength="500" placeholder="请填写 5–500 字的认证说明（如院系、班级等）"></textarea></label>
          <button class="btn btn-primary" type="submit" id="verify-submit-button">提交认证申请</button>
        </form>`;
      }
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">校内认证</h1>
          <p class="auth-lead">仅在学号无法实时匹配、转入人工复核时需要等待。</p>
        </div>
        <div class="auth-msg" id="verify-msg"></div>
        <div class="auth-card">
          <div class="seller-card">
            <div class="seller-avatar">${avatarInner(me.avatarKey, me.nickname)}</div>
            <div class="seller-meta"><strong>${escapeHtml(me.nickname)}</strong><span>${escapeHtml(me.studentIdMasked || '演示账号')}</span></div>
            <span class="tag ${statusClass}">${escapeHtml(label)}</span>
          </div>
          ${latest?.submittedAt ? `<p class="field-hint" style="margin-top:12px">${escapeHtml(formatDateTime(latest.submittedAt))} 提交人工复核</p>` : ''}
          ${latest?.decisionReason ? `<p class="field-hint" style="margin-top:4px">复核说明：${escapeHtml(latest.decisionReason)}</p>` : ''}
        </div>
        ${pending ? `<div class="panel-card"><p class="auth-lead" style="margin:0">可查看复核进度或退出登录；核验通过前不能浏览书目、发布或预约。</p></div>` : ''}
        ${actionHtml}
        <div class="btn-row" style="margin-top:16px;display:flex;gap:10px">
          <button class="btn btn-ghost" type="button" id="verify-refresh" style="flex:1">刷新状态</button>
          <button class="btn btn-danger-ghost" type="button" id="verify-logout" style="flex:1">退出登录</button>
        </div>
      `;
      const msg = document.getElementById('verify-msg');
      const showMsg = (text, success = false) => {
        msg.textContent = text;
        msg.classList.toggle('is-success', success);
        msg.classList.add('show');
      };
      document.getElementById('verify-refresh')?.addEventListener('click', () => renderRoute());
      document.getElementById('verify-logout')?.addEventListener('click', logout);
      document.getElementById('verify-invite-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const input = document.getElementById('verify-invite-code');
        const button = document.getElementById('verify-invite-submit');
        const code = input.value.trim();
        if (!code) {
          showMsg('请输入邀请码');
          return;
        }
        button.disabled = true;
        button.textContent = '正在提交…';
        try {
          await api('/verification/invite-codes/redeem', { method: 'POST', body: { code } });
          const updated = await api('/me');
          state.me = updated;
          state.me.campusVerificationStatus = updated.campusVerificationStatus;
          toast('认证成功');
          if (seq === state.renderSeq) navigate('/home');
        } catch (error) {
          showMsg(error.message || '邀请码验证失败');
          button.disabled = false;
          button.textContent = '提交邀请码';
        }
      });
      document.getElementById('verify-submit-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const input = document.getElementById('verify-statement');
        const button = document.getElementById('verify-submit-button');
        const statement = input.value.trim();
        const len = safeLength(statement);
        if (len < 5 || len > 500) {
          showMsg('认证说明需为 5–500 个字');
          return;
        }
        button.disabled = true;
        button.textContent = '正在提交…';
        try {
          await api('/verification/submissions', { method: 'POST', body: { statement } });
          showMsg('认证申请已提交，等待人工复核', true);
          button.textContent = '已提交';
        } catch (error) {
          showMsg(error.message || '提交失败，请稍后重试');
          button.disabled = false;
          button.textContent = '提交认证申请';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('verification-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '认证状态加载失败', error.message || '请稍后重试', '重新加载', 'verify-retry')}</div>`;
      document.getElementById('verify-retry')?.addEventListener('click', () => renderRoute());
    }
  };
  load();
}

/* ---------- Profile edit / change password / info ---------- */

function renderProfileEdit(seq) {
  setShell(`${navBar('个人资料', '#/profile')}<div class="page-body" id="profile-edit-content"><div class="spinner"></div></div>`);
  (async () => {
    try {
      const me = await api('/me');
      if (seq !== state.renderSeq) return;
      state.me = me;
      const box = document.getElementById('profile-edit-content');
      if (!box) return;
      let currentAvatar = me.avatarKey || 'avatar_default';
      let selectedPreset = '';
      const presetButtons = Object.entries(AVATAR_PRESETS)
        .map(
          ([key, meta]) => `<div class="avatar-choice ${key === currentAvatar ? 'is-active' : ''}" data-edit-preset="${key}" role="button" tabindex="0">
            <span class="avatar-sm">${escapeHtml(meta.glyph)}</span><span>${escapeHtml(meta.label)}</span>
          </div>`,
        )
        .join('');
      box.innerHTML = `
        <div class="auth-hero">
          <h1 class="auth-title">个人资料</h1>
          <p class="auth-lead">公开页只展示昵称、头像与认证标识。</p>
        </div>
        <div class="auth-msg" id="pe-msg"></div>
        <form class="auth-card" id="profile-edit-form" novalidate>
          <div class="field">
            <span class="field-label">头像</span>
            <div class="profile-edit-head">
              <div class="avatar-lg" id="pe-avatar">${avatarInner(currentAvatar, me.nickname)}</div>
              <div style="flex:1">
                <button class="btn btn-ghost" type="button" id="pe-upload-btn" style="padding:9px 12px;font-size:12px">上传自定义头像</button>
                <input id="pe-avatar-file" type="file" accept="image/jpeg,image/png,image/webp" hidden />
                <p class="field-hint">支持 JPG、PNG、WebP，单张不超过 5MB；也可在下方选择预设头像。</p>
              </div>
            </div>
          </div>
          <label class="field">
            <span class="field-label">公开昵称</span>
            <input class="input" id="pe-nickname" maxlength="12" value="${escapeHtml(me.nickname || '')}" placeholder="2–12 个字" />
            <p class="field-hint">2–12 个字，请勿使用学号或联系方式</p>
          </label>
          <div class="field">
            <span class="field-label">预设头像</span>
            <div class="avatar-choices" id="pe-presets">${presetButtons}</div>
          </div>
          <button class="btn btn-primary" id="pe-save" type="submit">保存修改</button>
        </form>
      `;
      const msg = document.getElementById('pe-msg');
      const showMsg = (text, success = false) => {
        msg.textContent = text;
        msg.classList.toggle('is-success', success);
        msg.classList.add('show');
      };
      const avatarBox = document.getElementById('pe-avatar');
      const updatePreview = () => {
        avatarBox.innerHTML = avatarInner(currentAvatar, me.nickname);
      };
      const markPresets = () => {
        box.querySelectorAll('[data-edit-preset]').forEach((node) => {
          node.classList.toggle('is-active', node.dataset.editPreset === selectedPreset);
        });
      };
      box.querySelectorAll('[data-edit-preset]').forEach((node) => {
        const choose = () => {
          selectedPreset = node.dataset.editPreset;
          currentAvatar = selectedPreset;
          markPresets();
          updatePreview();
        };
        node.addEventListener('click', choose);
        node.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            choose();
          }
        });
      });
      const fileInput = document.getElementById('pe-avatar-file');
      const uploadButton = document.getElementById('pe-upload-btn');
      uploadButton.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
          showMsg('只支持 JPG / PNG / WebP 图片');
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          showMsg('单张图片不能超过 5MB');
          return;
        }
        uploadButton.disabled = true;
        uploadButton.textContent = '头像上传中…';
        msg.classList.remove('show');
        try {
          const formData = new FormData();
          formData.append('file', file);
          const updated = await api('/me/avatar', { method: 'POST', body: formData });
          state.me = updated;
          currentAvatar = updated.avatarKey;
          selectedPreset = '';
          markPresets();
          updatePreview();
          showMsg('头像已更新，保存昵称后返回', true);
        } catch (error) {
          showMsg(error.message || '头像上传失败，请重试');
        } finally {
          uploadButton.disabled = false;
          uploadButton.textContent = '上传自定义头像';
        }
      });
      const form = document.getElementById('profile-edit-form');
      const saveButton = document.getElementById('pe-save');
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        msg.classList.remove('show', 'is-success');
        const nickname = document.getElementById('pe-nickname').value.trim();
        if (safeLength(nickname) < 2 || safeLength(nickname) > 12) {
          showMsg('昵称需为 2–12 个字');
          return;
        }
        saveButton.disabled = true;
        saveButton.textContent = '正在保存…';
        try {
          const payload = { nickname };
          if (selectedPreset) payload.avatarKey = selectedPreset;
          const updated = await api('/me', { method: 'PUT', body: payload });
          state.me = updated;
          toast('资料已更新');
          if (seq === state.renderSeq) navigate('/profile');
        } catch (error) {
          showMsg(error.message || '保存失败，请稍后重试');
          saveButton.disabled = false;
          saveButton.textContent = '保存修改';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('profile-edit-content');
      if (!box) return;
      box.innerHTML = `<div style="padding:24px">${stateCard('!', '资料加载失败', error.message || '请稍后重试', '返回我的', 'pe-back')}</div>`;
      document.getElementById('pe-back')?.addEventListener('click', () => navigate('/profile'));
    }
  })();
}

function renderChangePassword(seq) {
  setShell(`
    ${navBar('修改密码', '#/profile')}
    <div class="page-body">
      <div class="auth-hero">
        <h1 class="auth-title">修改密码</h1>
        <p class="auth-lead">修改成功后，其他设备上的登录会自动退出。</p>
      </div>
      <div class="auth-msg" id="cp-msg"></div>
      <form class="auth-card" id="cp-form" novalidate>
        <label class="field">
          <span class="field-label">当前密码</span>
          <input class="input" id="cp-current" type="password" autocomplete="current-password" maxlength="20" placeholder="请输入当前密码" />
        </label>
        <label class="field">
          <span class="field-label">新密码</span>
          <input class="input" id="cp-new" type="password" autocomplete="new-password" maxlength="20" placeholder="8–20 位字母与数字组合" />
          <p class="field-hint">8–20 位，需同时包含字母与数字，不能与原密码相同</p>
        </label>
        <label class="field">
          <span class="field-label">确认新密码</span>
          <input class="input" id="cp-confirm" type="password" autocomplete="new-password" maxlength="20" placeholder="再次输入新密码" />
        </label>
        <button class="btn btn-primary" id="cp-submit" type="submit">确认修改</button>
      </form>
    </div>
  `);
  const form = document.getElementById('cp-form');
  const msg = document.getElementById('cp-msg');
  const button = document.getElementById('cp-submit');
  const showMsg = (text, success = false) => {
    msg.textContent = text;
    msg.classList.toggle('is-success', success);
    msg.classList.add('show');
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    msg.classList.remove('show', 'is-success');
    const currentPassword = document.getElementById('cp-current').value;
    const newPassword = document.getElementById('cp-new').value;
    const confirmPassword = document.getElementById('cp-confirm').value;
    if (!currentPassword) {
      showMsg('请输入当前密码');
      return;
    }
    const ruleError = passwordRuleError(newPassword);
    if (ruleError) {
      showMsg(ruleError);
      return;
    }
    if (newPassword !== confirmPassword) {
      showMsg('两次输入的密码不一致');
      return;
    }
    if (currentPassword === newPassword) {
      showMsg('新密码不能与当前密码相同');
      return;
    }
    button.disabled = true;
    button.textContent = '正在保存…';
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword, confirmPassword },
      });
      toast('密码修改成功');
      if (seq === state.renderSeq) navigate('/profile');
    } catch (error) {
      showMsg(error.message || '修改失败，请稍后重试');
      button.disabled = false;
      button.textContent = '确认修改';
    }
  });
}

function renderInfo(route) {
  const topic = route.query.get('topic') || 'about';
  const docs = {
    about: {
      title: '关于书巷',
      cards: [
        { h: '书巷是什么', p: ['书巷是面向本校学生的二手书流转平台，帮助学生把闲置的教材、考研资料、课外书流转给需要的同学。', '当前页面是 H5 演示版，用于在浏览器中体验学生端全部主要功能。'] },
        { h: '我们的约定', p: ['学号认证 · 卖家实拍 · 校内面交', '平台不代收货款或定金，请在校内公共场所当面验书后再付款。'] },
      ],
    },
    safety: {
      title: '交易安全须知',
      cards: [
        { h: '当面验书再付款', p: ['请选择校内公共场所当面交易，先确认书名、版本、书况与实拍一致后再付款。', '平台不收取任何费用，不代收货款或定金，请勿提前转账。'] },
        { h: '保护个人信息', p: ['不要向对方泄露身份证号、银行卡号、验证码等敏感信息；发布与聊天中请勿填写手机号等隐私内容。', '发现虚假信息、诈骗或骚扰，请及时提交举报。'] },
      ],
    },
    privacy: {
      title: '隐私政策',
      cards: [
        { h: '我们保存什么', p: ['学号仅用于校内身份核验，只保存 HMAC 摘要与脱敏展示形式，不公开完整学号。', '昵称、头像、二手书信息、站内消息与预约记录用于提供交易与沟通功能。'] },
        { h: '如何使用', p: ['你的公开昵称、头像与在售书目会展示给其他同学；举报原文仅本人与授权运营可见。', '本演示环境仅用于功能验收，请勿填写真实敏感个人信息。'] },
      ],
    },
    terms: {
      title: '用户协议',
      cards: [
        { h: '账号与使用', p: ['书巷仅面向本校在册学生提供二手书流转服务，请使用真实、合法的身份信息注册与使用。', '不得发布违禁书刊、虚假信息，不得实施诈骗、骚扰或其他违法违规行为。'] },
        { h: '交易规则', p: ['平台提供信息展示与沟通工具，不代收货款或定金；交易请在校内公共场所当面验书完成。', '违规账号与书目可能被限制功能、强制下架或永久移除，处置记录与申诉流程以平台展示为准。'] },
      ],
    },
  };
  const doc = docs[topic] || docs.about;
  setShell(`
    ${navBar(doc.title, '#/profile')}
    <div class="page-body">
      <div class="auth-hero"><h1 class="auth-title">${escapeHtml(doc.title)}</h1><p class="auth-lead">书巷 · 学生端 H5 演示版</p></div>
      ${doc.cards.map((card) => `<div class="info-card"><h3>${escapeHtml(card.h)}</h3>${card.p.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}</div>`).join('')}
    </div>
  `);
}

/* ---------- Router ---------- */

async function renderRoute() {
  const seq = ++state.renderSeq;
  const route = parseRoute();
  state.route = route;

  const publicPages = ['login', 'register', 'forgot-password'];
  if (!publicPages.includes(route.page) && !state.token) {
    location.replace('#/login');
    return;
  }
  if (route.page === 'login') {
    renderLogin(seq);
    return;
  }
  if (route.page === 'register') {
    renderRegister(seq);
    return;
  }
  if (route.page === 'forgot-password') {
    renderForgotPassword();
    return;
  }

  if (!state.me) {
    app.innerHTML = bootScreen('正在恢复会话…');
    try {
      state.me = await api('/me');
    } catch (error) {
      if (seq !== state.renderSeq) return;
      if (!state.token) return;
      const retry = stateCard(
        '!',
        '无法连接到书巷',
        error.message || '请检查网络后重试',
        '重新加载',
        'boot-retry',
      );
      app.innerHTML = `<div class="screen" style="display:grid;place-items:center;padding:24px">${retry}</div>`;
      document.getElementById('boot-retry')?.addEventListener('click', () => renderRoute());
      return;
    }
    if (seq !== state.renderSeq) return;
  }

  switch (route.page) {
    case 'home':
      renderHome(seq, route);
      break;
    case 'detail':
      renderDetail(seq, route.params[0] ? decodeURIComponent(route.params[0]) : '');
      break;
    case 'publish':
      renderPublish(seq);
      break;
    case 'messages':
      renderMessages(seq);
      break;
    case 'chat':
      renderChat(seq, route.params[0] ? decodeURIComponent(route.params[0]) : '');
      break;
    case 'profile':
      renderProfile(seq);
      break;
    case 'verification':
      renderVerification(seq);
      break;
    case 'profile-edit':
      renderProfileEdit(seq);
      break;
    case 'change-password':
      renderChangePassword(seq);
      break;
    case 'info':
      renderInfo(route);
      break;
    case 'my-listings':
      renderMyListings(seq);
      break;
    case 'edit':
      renderListingEdit(seq, route.params[0] ? decodeURIComponent(route.params[0]) : '');
      break;
    case 'report':
      renderReport(seq, route);
      break;
    case 'my-reports':
      renderMyReports(seq);
      break;
    case 'booking':
      renderBooking(seq, route.params[0] ? decodeURIComponent(route.params[0]) : '');
      break;
    case 'reservations':
      renderReservations(seq, route);
      break;
    case 'reservation':
      renderReservationDetail(seq, route.params[0] ? decodeURIComponent(route.params[0]) : '');
      break;
    case 'enforcement':
      renderEnforcement(seq, route);
      break;
    case 'my-appeals':
      renderMyAppeals(seq);
      break;
    default:
      navigate('/home');
  }
}

document.addEventListener(
  'error',
  (event) => {
    if (event.target instanceof HTMLImageElement) {
      event.target.classList.add('is-broken');
    }
  },
  true,
);

window.addEventListener('hashchange', () => {
  renderRoute();
});

if (!location.hash || location.hash === '#') {
  location.replace(state.token ? '#/home' : '#/login');
}
renderRoute();
