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
              ? '<button class="btn btn-own" type="button" disabled>这是你发布的旧书</button>'
              : '<button class="btn btn-primary" type="button" id="contact-seller">联系卖家</button>'
          }
        </div>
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
      const items = Array.isArray(data?.items) ? data.items : [];
      const counterpart = conversation.counterpart?.nickname || '同学';
      const myId = state.me?.id;
      const listing = conversation.listing || {};
      const box = document.getElementById('chat-content');
      if (!box) return;
      const rows = items.length
        ? items
            .map((entry) => {
              const mine = entry.actorUserId === myId;
              const text =
                entry.kind === 'RESERVATION_CARD'
                  ? entry.body || '预约卡片'
                  : entry.body || '（空消息）';
              const actorName = mine ? state.me?.nickname : counterpart;
              return `<div class="message-row ${mine ? 'is-mine' : ''}">
                <div class="message-avatar">${escapeHtml(firstChar(actorName))}</div>
                <div>
                  <div class="message-bubble">${escapeHtml(text)}</div>
                  <div class="message-time">${escapeHtml(formatTime(entry.createdAt))}</div>
                </div>
              </div>`;
            })
            .join('')
        : '<div class="state-card" style="margin-top:12px">还没有消息记录</div>';
      box.innerHTML = `
        <div class="chat-wrap">
          <div class="chat-context">
            ${miniCover(listing)}
            <div>
              <strong>与 ${escapeHtml(counterpart)} 的对话</strong>
              <span>关于《${escapeHtml(listing.title || '关联书目')}》 · <a href="#/detail/${encodeURIComponent(listing.id || '')}" style="color: var(--ink); text-decoration: underline;">查看书目</a></span>
            </div>
          </div>
          ${rows}
          <div class="chat-readonly">只读演示 · 不支持发送新消息</div>
        </div>
      `;
      const last = items[items.length - 1];
      if (last && Number(conversation.unreadCount) > 0) {
        api(`/conversations/${encodeURIComponent(conversationId)}/read`, {
          method: 'POST',
          body: { lastReadEntryId: last.id },
        })
          .then(() => {
            state.totalUnread = Math.max(0, state.totalUnread - (Number(conversation.unreadCount) || 0));
            updateMessagesBadge();
          })
          .catch(() => {});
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
      const [me, mine] = await Promise.all([api('/me'), api('/me/listings?limit=20')]);
      if (seq !== state.renderSeq) return;
      state.me = me;
      const listings = Array.isArray(mine?.items) ? mine.items : [];
      const box = document.getElementById('profile-content');
      if (!box) return;
      const verifiedLabel =
        me.campusVerificationStatus === 'VERIFIED' ? '本校已认证' : '待认证';
      box.innerHTML = `
        <section class="profile-hero fade-in">
          <div class="profile-main">
            <div class="profile-avatar">${escapeHtml(firstChar(me.nickname))}</div>
            <div>
              <h1 class="profile-name">${escapeHtml(me.nickname || '同学')}</h1>
              <div class="profile-sub">${escapeHtml(me.studentIdMasked || '演示账号')} · ${escapeHtml(verifiedLabel)}</div>
            </div>
          </div>
          <div class="profile-stats">
            <div class="stat-box"><strong>${Number(me.onSaleCount) || 0}</strong><span>在售旧书</span></div>
            <div class="stat-box"><strong>${Number(me.completedDeals) || 0}</strong><span>累计成交</span></div>
            <div class="stat-box"><strong>${listings.length}</strong><span>我的发布</span></div>
          </div>
        </section>
        <div class="profile-body">
          <div class="section-heading">
            <h2 class="section-title">我的发布</h2>
            <span class="section-count">${listings.length} 本</span>
          </div>
          ${
            listings.length
              ? `<div class="my-listing-list">${listings.map(myListingRow).join('')}</div>`
              : stateCard('书', '还没有发布旧书', '去发布第一本闲置旧书吧。', '去发布', 'profile-go-publish')
          }
          <div class="profile-actions">
            <a class="btn btn-primary" href="#/publish">发布旧书</a>
            <button class="btn btn-danger-ghost" type="button" id="logout-button">退出登录</button>
          </div>
        </div>
      `;
      document.getElementById('profile-go-publish')?.addEventListener('click', () => navigate('/publish'));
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

/* ---------- Router ---------- */

async function renderRoute() {
  const seq = ++state.renderSeq;
  const route = parseRoute();
  state.route = route;

  if (route.page !== 'login' && !state.token) {
    location.replace('#/login');
    return;
  }
  if (route.page === 'login') {
    renderLogin(seq);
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
