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

/* ---------- Original miniprogram view helpers ---------- */

const ORIGINAL_CONDITIONS = [
  { key: 'BRAND_NEW', label: '全新', icon: '/assets/conditions/brand_new.png', description: '未拆封或从未使用，无阅读、书写痕迹' },
  { key: 'LIKE_NEW_90', label: '九成新', icon: '/assets/conditions/like_new_90.png', description: '几乎无使用痕迹，封面书脊完整，可有极少量标注' },
  { key: 'LIKE_NEW_80', label: '八成新', icon: '/assets/conditions/like_new_80.png', description: '有正常使用痕迹，少量笔记或划线，无缺页' },
  { key: 'GOOD_70', label: '七成新', icon: '/assets/conditions/good_70.png', description: '明显使用痕迹，较多笔记/划线或边角磨损，正文完整' },
  { key: 'FAIR_60_OR_BELOW', label: '六成新及以下', icon: '/assets/conditions/fair_60_or_below.png', description: '明显破损、污渍、缺页、脱页或大量书写，须具体披露' },
];
const ORIGINAL_STATUS_LABELS = {
  ON_SALE: '在售',
  RESERVATION_PENDING: '预约中',
  RESERVED: '已预约',
  SOLD: '已售出',
  DELISTED: '已下架（主动下架）',
  FORCE_DELISTED: '已下架（运营强制）',
  REMOVED: '已移除',
};
const ORIGINAL_VERIFY_LABELS = { UNVERIFIED: '未认证', PENDING: '审核中', VERIFIED: '已认证', REJECTED: '未通过' };
const ORIGINAL_AVATARS = {
  avatar_default: '/assets/avatars/avatar_default.png',
  avatar_leaf: '/assets/avatars/avatar_leaf.png',
  avatar_sun: '/assets/avatars/avatar_sun.png',
};
const BOOK_COVER_RULES = [
  ['高等数学', '/assets/covers/real_gaoshu.jpg'],
  ['概率论与数理统计', '/assets/covers/real_gailv.jpg'],
  ['线性代数', '/assets/covers/real_xianxing.jpg'],
  ['考研英语', '/assets/covers/real_kaoyan.jpg'],
  ['大学英语四级', '/assets/covers/real_cet4.jpg'],
  ['活着', '/assets/covers/real_huozhe.jpg'],
  ['百年孤独', '/assets/covers/real_bainian.jpg'],
  ['现代汉语词典', '/assets/covers/real_hanyu.jpg'],
  ['牛津高阶', '/assets/covers/real_niujin.jpg'],
  ['大学物理', '/assets/covers/real_wuli.jpg'],
];
const CATEGORY_FALLBACK_COVERS = {
  TEXTBOOK: '/assets/covers/real_gaoshu.jpg',
  EXAM_PREP: '/assets/covers/real_kaoyan.jpg',
  LITERATURE: '/assets/covers/real_huozhe.jpg',
  REFERENCE: '/assets/covers/real_hanyu.jpg',
};
const COVER_TONE = { TEXTBOOK: 'tone-textbook', EXAM_PREP: 'tone-exam', LITERATURE: 'tone-literature', REFERENCE: 'tone-reference' };

function normalizeCoverTitle(title) {
  return String(title || '').replace(/[(（【[].*?[）)\]】]/g, '').replace(/\s+/g, '').toLowerCase();
}

function resolveBookCover(title, category) {
  const normalized = normalizeCoverTitle(title);
  if (normalized) {
    const matched = BOOK_COVER_RULES.find(([needle]) => normalized.indexOf(needle) !== -1);
    if (matched) return matched[1];
  }
  return CATEGORY_FALLBACK_COVERS[category] || CATEGORY_FALLBACK_COVERS.TEXTBOOK;
}

function coverHash(title, category) {
  let hash = 2166136261;
  const text = `${title}|${category}`;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function originalAvatarUrl(avatarKey) {
  const key = typeof avatarKey === 'string' ? avatarKey.trim() : '';
  if (key.startsWith('/uploads/avatars/')) return key;
  return ORIGINAL_AVATARS[key] || ORIGINAL_AVATARS.avatar_default;
}

function originalCondition(level) {
  return ORIGINAL_CONDITIONS.find((item) => item.key === level) || ORIGINAL_CONDITIONS[0];
}

function originalStatus(status) {
  return ORIGINAL_STATUS_LABELS[status] || status || '';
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

function originalPriceView(priceCents, originalPriceCents) {
  const belowOriginal = priceCents < originalPriceCents;
  const equalOriginal = priceCents === originalPriceCents;
  const oneDecimal = belowOriginal ? Math.round((priceCents * 100) / originalPriceCents) / 10 : 0;
  return {
    belowOriginal,
    priceText: formatPrice(priceCents),
    originalText: formatPrice(originalPriceCents),
    originalStruck: belowOriginal,
    discountText: belowOriginal ? `${oneDecimal.toFixed(1)}折` : equalOriginal ? '原价出让' : '',
  };
}

function coverHtml({ title, category, imageSrc = '', size = 'card' }) {
  const seed = coverHash(title, category);
  const motif = seed % 4;
  const serial = String((seed % 97) + 1).padStart(2, '0');
  const tone = COVER_TONE[category] || COVER_TONE.TEXTBOOK;
  const fallback = resolveBookCover(title, category);
  const image = imageSrc || fallback;
  return `<div class="cover cover-${size} ${tone} motif-${motif} has-image">
    <img class="cover-real" src="${escapeHtml(image)}" data-fallback="${escapeHtml(fallback)}" alt="" loading="lazy" />
    <div class="cover-grain"></div>
    <div class="cover-head"><span class="cover-series">书巷文库</span><span class="cover-no">No.${serial}</span></div>
    <div class="cover-motif"><div class="motif-shape shape-a"></div><div class="motif-shape shape-b"></div><div class="motif-shape shape-c"></div></div>
    <div class="cover-body"><div class="cover-title">${escapeHtml(title)}</div><div class="cover-rule"></div></div>
    <div class="cover-foot"><span class="cover-category">${escapeHtml(categoryLabel(category))}</span><span class="cover-imprint">平台书封</span></div>
  </div>`;
}

function originalCardView(item) {
  const rawCover = item.coverImageKey || (Array.isArray(item.imageKeys) && item.imageKeys.length ? item.imageKeys[0] : '');
  const coverImage = rawCover ? imageUrlFor(rawCover) : '';
  const price = originalPriceView(item.priceCents, item.originalPriceCents);
  const condition = originalCondition(item.conditionLevel);
  const sellerName = item.seller?.nickname || '同学';
  return {
    ...price,
    id: item.id,
    title: item.title,
    category: item.category,
    categoryLabel: categoryLabel(item.category),
    coverImage,
    conditionIcon: condition.icon,
    conditionLabel: condition.label,
    sellerName,
    sellerAvatar: originalAvatarUrl(item.seller?.avatarKey),
    sellerVerified: Boolean(item.seller?.verified),
    sellerId: item.seller?.id || '',
    completedDeals: Number(item.seller?.completedDeals) || 0,
    conditionNote: item.conditionNote || '',
    status: item.status || '',
    statusLabel: originalStatus(item.status),
    publishedAt: formatDateTime(item.firstPublishedAt),
    conditionDescription: condition.description,
  };
}

function wxNav(title, { backHref = '', dark = false } = {}) {
  return `<div class="wx-nav ${dark ? 'is-dark' : ''}">
    ${backHref ? `<a class="wx-nav-back" href="${escapeHtml(backHref)}" aria-label="返回"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg></a>` : '<span></span>'}
    <span class="wx-nav-title">${escapeHtml(title)}</span>
    <span class="wx-capsule" aria-hidden="true"><span>•••</span><span>◎</span></span>
  </div>`;
}

function miniCover(item) {
  const cover =
    imageUrlFor(item?.coverImageKey) || resolveBookCover(item?.title || '', item?.category || 'TEXTBOOK');
  return `<div class="mini-cover">
    <div class="mini-cover-fallback">${escapeHtml(firstChar(item?.title || '书'))}</div>
    <img src="${escapeHtml(cover)}" alt="" loading="lazy" />
  </div>`;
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
  const icons = {
    home: ['/assets/tabs/home.png', '/assets/tabs/home_active.png'],
    publish: ['/assets/tabs/publish.png', '/assets/tabs/publish_active.png'],
    messages: ['/assets/tabs/messages.png', '/assets/tabs/messages_active.png'],
    profile: ['/assets/tabs/profile.png', '/assets/tabs/profile_active.png'],
  };
  const item = (key, href, label, extra = '') => `
    <a class="tab-item ${active === key ? 'is-active' : ''}" data-tab="${key}" href="${href}">
      <img class="tab-icon" src="${active === key ? icons[key][1] : icons[key][0]}" alt="" />${extra}<span>${label}</span>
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
    <div class="orig-ui auth-screen">
      ${wxNav('书巷', { dark: true })}
      <div class="auth-page">
        <div class="auth-hero">
          <div class="auth-wordmark serif">书巷</div>
          <div class="auth-hero-line">本校学生的二手书流转</div>
          <div class="auth-hero-note">仅限本校在册学生</div>
          <div class="bookplate" aria-hidden="true">
            <div class="bookplate-frame">
              <span class="bookplate-top">EX LIBRIS</span>
              <div class="bookplate-mark serif">巷</div>
              <span class="bookplate-bottom">SHUXIANG</span>
            </div>
          </div>
        </div>
        <div class="auth-body">
          <div class="auth-title serif">欢迎回来</div>
          <div class="auth-subtitle">使用学号和密码登录</div>
          <div class="field">
            <span class="field-label">学号</span>
            <div class="input-wrap">
              <input class="input-inner" id="login-student-id" inputmode="text" autocapitalize="characters" maxlength="32" placeholder="请输入学号" autocomplete="username" />
            </div>
            <div class="field-error" id="login-student-error" style="display:none"></div>
          </div>
          <div class="field">
            <span class="field-label">密码</span>
            <div class="input-wrap">
              <input class="input-inner" id="login-password" type="password" maxlength="20" placeholder="请输入密码" autocomplete="current-password" />
              <div class="input-accessory" id="login-toggle">显示</div>
            </div>
            <div class="field-error" id="login-password-error" style="display:none"></div>
          </div>
          <div class="feedback feedback-error" id="login-error" style="display:none"></div>
          <button class="primary-button auth-submit" id="login-submit" type="button">登录</button>
          <div class="auth-links">
            <a class="btn-text" href="#/register">注册账号</a>
            <a class="btn-text muted" href="#/forgot-password">忘记密码？</a>
          </div>
        </div>
      </div>
    </div>
  `);

  const studentInput = document.getElementById('login-student-id');
  const passwordInput = document.getElementById('login-password');
  const studentError = document.getElementById('login-student-error');
  const passwordError = document.getElementById('login-password-error');
  const errorBox = document.getElementById('login-error');
  const button = document.getElementById('login-submit');
  const toggle = document.getElementById('login-toggle');
  const showError = (message) => {
    errorBox.textContent = message;
    errorBox.style.display = message ? 'block' : 'none';
  };
  toggle.addEventListener('click', () => {
    const show = passwordInput.type === 'password';
    passwordInput.type = show ? 'text' : 'password';
    toggle.textContent = show ? '隐藏' : '显示';
  });
  const submit = async () => {
    const studentId = studentInput.value.trim();
    const password = passwordInput.value;
    studentError.style.display = 'none';
    passwordError.style.display = 'none';
    showError('');
    if (!studentId) {
      studentError.textContent = '请输入学号';
      studentError.style.display = 'block';
      return;
    }
    if (!password) {
      passwordError.textContent = '请输入密码';
      passwordError.style.display = 'block';
      return;
    }
    button.disabled = true;
    button.textContent = '正在登录…';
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
      navigate(result.nextStep === 'verification' ? '/verification' : '/home');
    } catch (error) {
      showError(error.message || '登录失败，请稍后重试');
      button.disabled = false;
      button.textContent = '登录';
    }
  };
  button.addEventListener('click', submit);
  passwordInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  });
  studentInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      passwordInput.focus();
    }
  });
}

/* ---------- Home ---------- */

function originalStateCard({ symbol = '!', title, copy, buttonLabel, buttonId, soft = false }) {
  return `<div class="state-card fade-in">
    <div class="state-symbol ${soft ? 'soft' : ''}">${escapeHtml(symbol)}</div>
    <div class="state-title">${escapeHtml(title)}</div>
    <div class="state-copy">${escapeHtml(copy)}</div>
    ${buttonLabel ? `<button class="primary-button state-button" type="button" id="${buttonId}">${escapeHtml(buttonLabel)}</button>` : ''}
  </div>`;
}

function originalSkeletonList() {
  return `<div class="skeleton-list">
    ${Array.from({ length: 3 })
      .map(
        () => `<div class="skeleton-row">
          <div class="skeleton-cover skeleton-block"></div>
          <div class="skeleton-lines">
            <div class="skeleton-tags"><div class="skeleton-tag skeleton-block"></div><div class="skeleton-tag skeleton-block short"></div></div>
            <div class="skeleton-line skeleton-block wide"></div>
            <div class="skeleton-line skeleton-block narrow"></div>
            <div class="skeleton-line skeleton-block medium"></div>
            <div class="skeleton-line skeleton-block narrow"></div>
          </div>
        </div>`,
      )
      .join('')}
  </div>`;
}

function originalHomeCard(item) {
  const view = originalCardView(item);
  const cover = coverHtml({ title: view.title, category: view.category, imageSrc: view.coverImage, size: 'card' });
  return `<a class="book-card" href="#/detail/${encodeURIComponent(view.id)}">
    <div class="book-cover-wrap">
      <div class="book-cover-inner">${cover}</div>
      ${view.belowOriginal && view.discountText ? `<div class="book-cover-badge">${escapeHtml(view.discountText)}</div>` : ''}
    </div>
    <div class="book-body">
      <div class="book-tags">
        <div class="tag-chip tag-chip-condition"><img class="condition-icon" src="${escapeHtml(view.conditionIcon)}" alt="" /><span>${escapeHtml(view.conditionLabel)}</span></div>
        <div class="tag-chip tag-chip-category">${escapeHtml(view.categoryLabel)}</div>
      </div>
      <div class="book-title serif">${escapeHtml(view.title)}</div>
      <div class="price-row">
        <span class="price-main">${view.priceText}</span>
        ${view.originalStruck ? `<span class="price-original price-struck">原价 ${view.originalText}</span>` : !view.belowOriginal ? '<span class="price-plain">原价出让</span>' : ''}
      </div>
      <div class="seller-row">
        <img class="seller-avatar" src="${escapeHtml(view.sellerAvatar)}" alt="" />
        <span class="seller-name">${escapeHtml(view.sellerName)}</span>
        ${view.sellerVerified ? '<span class="seller-verified"><span class="verified-dot"></span><span>本校已认证</span></span>' : ''}
      </div>
    </div>
  </a>`;
}

function renderHome(seq, route) {
  const rawCategory = route.query.get('category') || 'TEXTBOOK';
  const category = CATEGORIES.some((item) => item.key === rawCategory) ? rawCategory : 'TEXTBOOK';
  const label = categoryLabel(category);
  const hint = categoryHint(category);
  const readOnly = state.me?.status === 'BANNED';
  const tabs = CATEGORIES.map(
    (item) =>
      `<a class="category-tab ${item.key === category ? 'category-tab-active' : ''}" href="#/home?category=${encodeURIComponent(item.key)}"><span>${escapeHtml(item.label)}</span></a>`,
  ).join('');
  setShell(
    `
    <div class="orig-ui">
      ${wxNav('首页')}
      <div class="home-page">
        <div class="home-masthead">
          <div class="home-brand">
            <div class="home-brand-main">
              <div class="home-wordmark-row">
                <span class="home-wordmark">书巷</span>
                <div class="home-seal"><span class="home-seal-char">藏</span><span class="home-seal-char">书</span></div>
              </div>
              <div class="home-tagline">本校学生的二手书流转</div>
            </div>
            <div class="home-book-fan">
              <img class="home-fan-book fan-left" src="/assets/covers/real_gaoshu.jpg" alt="" />
              <img class="home-fan-book fan-mid" src="/assets/covers/real_huozhe.jpg" alt="" />
              <img class="home-fan-book fan-right" src="/assets/covers/real_gailv.jpg" alt="" />
            </div>
          </div>
          <a class="home-search" href="#/search">
            <span class="icon-search home-search-icon"></span>
            <span class="home-search-placeholder">搜索书名</span>
            <span class="home-search-action">搜索</span>
          </a>
          <div class="trust-row">
            <span class="trust-label">书巷约定</span>
            <span class="trust-chip trust-chip-ink"><span class="trust-chip-dot"></span><span>学号认证</span></span>
            <span class="trust-chip trust-chip-brass"><span class="trust-chip-dot"></span><span>平台书封</span></span>
            <span class="trust-chip trust-chip-paper"><span class="trust-chip-dot"></span><span>校内面交</span></span>
          </div>
        </div>
        <div class="category-bar" role="tablist">${tabs}</div>
        <div class="home-content">
          <div class="list-heading">
            <div class="list-heading-main"><div class="list-heading-bar"></div><span class="list-heading-label">${escapeHtml(label)} · 在售</span></div>
            <span class="list-heading-count" id="home-count"></span>
          </div>
          <div class="list-caption"><div class="list-caption-mark"></div><span>${escapeHtml(hint)}</span></div>
          ${readOnly ? '<div class="readonly-banner">账号当前为只读状态，可浏览书目与查看本人记录，暂不能发布、留言或预约。</div>' : ''}
          <div id="home-list-area">${originalSkeletonList()}</div>
        </div>
      </div>
    </div>
  `,
    'home',
  );

  (async () => {
    try {
      const data = await api(`/listings?limit=20&category=${encodeURIComponent(category)}`);
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const countEl = document.getElementById('home-count');
      if (countEl) countEl.textContent = data?.nextCursor ? '最新发布' : `共 ${items.length} 本`;
      const area = document.getElementById('home-list-area');
      if (!area) return;
      if (!items.length) {
        area.innerHTML = `${originalStateCard({
          symbol: '书',
          soft: true,
          title: `${label}还没有在售的书`,
          copy: '可以把闲置的旧书发布到这里',
          buttonLabel: '去发布',
          buttonId: 'home-go-publish',
        })}`;
        document.getElementById('home-go-publish')?.addEventListener('click', () => navigate('/publish'));
      } else {
        area.innerHTML = `<div class="listing-list">${items.map(originalHomeCard).join('')}
          <a class="home-cta" href="#/publish">
            <div class="home-cta-copy"><div class="home-cta-title">书架上有闲置？</div><div class="home-cta-sub">发布到书巷，让它遇见下一位同学</div></div>
            <div class="home-cta-btn">去发布</div>
          </a>
          <div class="list-footer">没有更多了</div>
        </div>`;
      }
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const area = document.getElementById('home-list-area');
      if (!area) return;
      area.innerHTML = originalStateCard({
        title: '书目没有加载成功',
        copy: error.message || '请稍后重试',
        buttonLabel: '重新加载',
        buttonId: 'home-retry',
      });
      document.getElementById('home-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

/* ---------- Search ---------- */

const SEARCH_HISTORY_KEY = 'shuxiang.demo.searchHistory';

function loadSearchHistory() {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(list) {
  try {
    localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(list.slice(0, 10)));
  } catch {
    /* ignore */
  }
}

function searchHighlight(title, keyword) {
  const index = title.toLowerCase().indexOf(keyword.toLowerCase());
  if (index < 0) return escapeHtml(title);
  return `${escapeHtml(title.slice(0, index))}<span class="title-hit">${escapeHtml(title.slice(index, index + keyword.length))}</span>${escapeHtml(title.slice(index + keyword.length))}`;
}

function renderSearch(seq, route) {
  const initialKeyword = (route.query.get('q') || '').trim();
  let keyword = initialKeyword;
  let normalizedKeyword = '';
  let items = [];
  let nextCursor = null;
  let loading = false;
  let loadingMore = false;
  let searched = false;
  let errorMessage = '';
  let fieldError = '';
  let history = loadSearchHistory();

  setShell(`
    <div class="orig-ui">
      ${wxNav('搜索', { backHref: '#/home' })}
      <div class="search-page">
        <div class="search-top">
          <div class="search-bar">
            <span class="icon-search"></span>
            <input class="search-input" id="search-keyword" value="${escapeHtml(keyword)}" placeholder="输入书名关键词" maxlength="60" autocomplete="off" />
            <span class="icon-close" id="search-clear" style="${keyword ? '' : 'display:none'}"></span>
            <span class="search-submit" id="search-submit">搜索</span>
          </div>
          <div class="search-field-error" id="search-field-error" style="${fieldError ? '' : 'display:none'}">${escapeHtml(fieldError)}</div>
        </div>
        <div class="search-content" id="search-content"></div>
      </div>
    </div>
  `);

  const input = document.getElementById('search-keyword');
  const clearIcon = document.getElementById('search-clear');
  const fieldErrorEl = document.getElementById('search-field-error');
  const content = document.getElementById('search-content');

  const renderHistory = () => {
    if (!searched) {
      const chips = history.length
        ? `<div class="history-chips">${history.map((term) => `<button class="history-chip" type="button" data-term="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join('')}</div>`
        : `<div class="search-empty-initial">
            <div class="empty-illustration"><div class="empty-shelf-line"></div><div class="empty-book b1"></div><div class="empty-book b2"></div><div class="empty-book b3"></div><div class="empty-shelf-line bottom"></div></div>
            <div class="search-empty-text">输入书名关键词开始找书</div>
          </div>`;
      content.innerHTML = `<div class="history-head"><span class="history-title">最近搜索</span>${history.length ? '<span class="history-clear" id="search-history-clear">清空</span>' : ''}</div>${chips}`;
      document.getElementById('search-history-clear')?.addEventListener('click', () => {
        history = [];
        saveSearchHistory(history);
        renderHistory();
      });
      content.querySelectorAll('[data-term]').forEach((chip) => {
        chip.addEventListener('click', () => {
          keyword = chip.dataset.term;
          input.value = keyword;
          clearIcon.style.display = '';
          performSearch(keyword);
        });
      });
    }
  };

  const renderResults = () => {
    if (loading) {
      content.innerHTML = originalSkeletonList();
      return;
    }
    if (errorMessage) {
      content.innerHTML = originalStateCard({
        title: '书目没有加载成功',
        copy: errorMessage,
        buttonLabel: '重新搜索',
        buttonId: 'search-retry',
      });
      document.getElementById('search-retry')?.addEventListener('click', () => performSearch(normalizedKeyword, false));
      return;
    }
    if (!items.length) {
      content.innerHTML = `<div class="state-card empty-card fade-in">
        <div class="state-symbol soft">书</div>
        <div class="state-title">没有找到相关书籍</div>
        <div class="state-copy">搜索只匹配书名，试试更短的关键词，如“高数”</div>
        <button class="primary-button state-button" type="button" id="search-go-home">回首页按分类看看</button>
        <div class="empty-secondary" id="search-focus">修改关键词</div>
      </div>`;
      document.getElementById('search-go-home')?.addEventListener('click', () => navigate('/home'));
      document.getElementById('search-focus')?.addEventListener('click', () => input.focus());
      return;
    }
    content.innerHTML = `
      <div class="search-summary">“${escapeHtml(normalizedKeyword)}” · ${nextCursor ? `已显示 ${items.length} 本` : `${items.length} 本在售`}</div>
      <div class="listing-list">
        ${items
          .map((item) => {
            const view = originalCardView(item);
            const cover = coverHtml({ title: view.title, category: view.category, imageSrc: view.coverImage, size: 'card' });
            return `<a class="book-card" href="#/detail/${encodeURIComponent(view.id)}">
              <div class="book-cover-wrap">${cover}</div>
              <div class="book-body">
                <div class="book-condition"><img class="condition-icon" src="${escapeHtml(view.conditionIcon)}" alt="" /><span>${escapeHtml(view.conditionLabel)}</span></div>
                <div class="book-title serif">${searchHighlight(view.title, normalizedKeyword)}</div>
                <div class="price-row">
                  <span class="price-main">${view.priceText}</span>
                  ${view.originalStruck ? `<span class="price-original price-struck">原价 ${view.originalText}</span>` : !view.belowOriginal ? '<span class="price-plain">原价出让</span>' : ''}
                  ${view.belowOriginal && view.discountText ? `<span class="price-tag">${escapeHtml(view.discountText)}</span>` : ''}
                </div>
                <div class="seller-row">
                  <img class="seller-avatar" src="${escapeHtml(view.sellerAvatar)}" alt="" />
                  <span class="seller-name">${escapeHtml(view.sellerName)}</span>
                  ${view.sellerVerified ? '<span class="seller-verified">本校已认证</span>' : ''}
                </div>
              </div>
            </a>`;
          })
          .join('')}
        ${nextCursor ? '<button class="secondary-button search-more" id="search-more" type="button">加载更多</button>' : '<div class="list-footer">没有更多了</div>'}
      </div>
    `;
    document.getElementById('search-more')?.addEventListener('click', () => loadMore());
  };

  const searchRequest = async (query, cursor, append) => {
    const path = `/search?q=${encodeURIComponent(query)}&limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const data = await api(path);
    if (seq !== state.renderSeq) return;
    const pageItems = Array.isArray(data?.items) ? data.items : [];
    items = append ? [...items, ...pageItems] : pageItems;
    nextCursor = data?.nextCursor || null;
  };

  const performSearch = async (raw, record = true) => {
    const query = String(raw ?? '').trim();
    fieldErrorEl.style.display = 'none';
    if (!query) {
      fieldError = '请输入书名关键词';
      fieldErrorEl.textContent = fieldError;
      fieldErrorEl.style.display = '';
      return;
    }
    if (safeLength(query) > 60) {
      fieldError = '关键词最多 60 个字符';
      fieldErrorEl.textContent = fieldError;
      fieldErrorEl.style.display = '';
      return;
    }
    normalizedKeyword = query;
    keyword = query;
    input.value = query;
    clearIcon.style.display = '';
    searched = true;
    loading = true;
    loadingMore = false;
    errorMessage = '';
    items = [];
    nextCursor = null;
    renderResults();
    if (record) {
      history = [query, ...history.filter((item) => item !== query)].slice(0, 10);
      saveSearchHistory(history);
    }
    try {
      await searchRequest(query, null, false);
      loading = false;
      renderResults();
    } catch (error) {
      loading = false;
      errorMessage = error.message || '请稍后重试';
      renderResults();
    }
  };

  const loadMore = async () => {
    if (loadingMore || !nextCursor) return;
    loadingMore = true;
    try {
      await searchRequest(normalizedKeyword, nextCursor, true);
      loadingMore = false;
      renderResults();
    } catch (error) {
      loadingMore = false;
      toast(error.message || '加载失败，请重试');
    }
  };

  input.addEventListener('input', () => {
    keyword = input.value;
    clearIcon.style.display = keyword ? '' : 'none';
    if (!searched) {
      // while typing before first search the history remains visible
    }
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      performSearch(input.value);
    }
  });
  clearIcon.addEventListener('click', () => {
    keyword = '';
    input.value = '';
    clearIcon.style.display = 'none';
    searched = false;
    errorMessage = '';
    fieldErrorEl.style.display = 'none';
    renderHistory();
    input.focus();
  });
  document.getElementById('search-submit').addEventListener('click', () => performSearch(input.value));

  if (initialKeyword) {
    performSearch(initialKeyword, false);
  } else {
    renderHistory();
  }
}

/* ---------- Detail ---------- */

function renderDetail(seq, id) {
  if (!id) {
    navigate('/home');
    return;
  }
  setShell(`
    <div class="orig-ui">
      ${wxNav('书目详情', { backHref: '#/home' })}
      <div class="detail-page" id="detail-content">
        <div class="state-card detail-state">
          <div class="loading-cover skeleton-block"></div>
          <div class="state-caption">正在翻开这本书…</div>
        </div>
      </div>
    </div>
  `);
  (async () => {
    try {
      const item = await api(`/listings/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('detail-content');
      if (!box) return;
      const view = originalCardView(item);
      const condition = originalCondition(item.conditionLevel);
      const rawImages = Array.isArray(item.imageKeys) && item.imageKeys.length ? item.imageKeys : [item.coverImageKey];
      const images = rawImages.map(imageUrlFor).filter(Boolean);
      const isOwner = state.me?.id === item.seller?.id;
      const readOnly = state.me?.status === 'BANNED';
      const active = state.me?.status === 'ACTIVE';
      const canEdit = isOwner && active && (item.status === 'ON_SALE' || item.status === 'DELISTED');
      const canManage = isOwner && active;
      const canBook = !isOwner && active && item.status === 'ON_SALE';
      let bookingNotice = '';
      if (readOnly) bookingNotice = '账号已被封禁，无法预约交易。';
      else if (isOwner) bookingNotice = '这是你发布的书目，不能预约自己的书。';
      else if (item.status === 'RESERVATION_PENDING') bookingNotice = '当前书目为预约中，已有待确认预约，暂不可再次预约。';
      else if (item.status === 'RESERVED') bookingNotice = '当前书目为已预约（待交易），暂不可再次预约。';
      else if (item.status !== 'ON_SALE') bookingNotice = `当前书目为「${view.statusLabel}」，暂不可预约。`;
      const statusNotice = item.status === 'ON_SALE' ? '' : `当前书目状态：${view.statusLabel}`;
      const gallery = images.length
        ? `<div class="detail-gallery" id="detail-gallery">
            ${images.map((src) => `<div class="detail-slide"><img class="detail-photo" src="${escapeHtml(src)}" alt="${escapeHtml(view.title)}" /></div>`).join('')}
            ${images.length > 1 ? `<div class="gallery-dots">${images.map((_, index) => `<span class="gallery-dot ${index === 0 ? 'is-active' : ''}"></span>`).join('')}</div>` : ''}
          </div>`
        : coverHtml({ title: view.title, category: view.category, size: 'detail' });
      box.innerHTML = `
        ${statusNotice ? `<div class="status-banner">${escapeHtml(statusNotice)}</div>` : ''}
        ${readOnly ? '<div class="status-banner banned-banner">账号当前为只读状态，可查看书目与本人记录，暂不能留言或预约。</div>' : ''}
        <div class="detail-hero">
          ${gallery}
          <div class="cover-caption"><span>${images.length > 0 ? `卖家实拍 · ${images.length} 张` : '平台示意图 · 非实物照片'}</span></div>
        </div>
        <div class="detail-section title-section">
          <div class="detail-title serif">${escapeHtml(view.title)}</div>
          <div class="meta-line">
            <span class="tag">${escapeHtml(view.categoryLabel)}</span>
            ${item.status !== 'ON_SALE' ? `<span class="tag">${escapeHtml(view.statusLabel)}</span>` : ''}
          </div>
          <div class="price-line">
            <span class="detail-price">${view.priceText}</span>
            ${view.originalStruck ? `<span class="detail-original price-struck">原价 ${view.originalText}</span>` : !view.belowOriginal ? '<span class="price-plain">原价出让</span>' : ''}
            ${view.belowOriginal && view.discountText ? `<span class="detail-tag">${escapeHtml(view.discountText)}</span>` : ''}
          </div>
          <div class="price-note">原价为卖家填写，不代表平台核定市场价</div>
        </div>
        <div class="detail-section">
          <div class="section-title">成色与书况</div>
          <div class="condition-row">
            <img class="detail-condition-icon" src="${escapeHtml(condition.icon)}" alt="" />
            <div class="condition-main">
              <div class="condition-name">${escapeHtml(condition.label)}</div>
              <div class="condition-desc">${escapeHtml(condition.description)}</div>
            </div>
          </div>
          <div class="condition-note-block"><div class="condition-note">${escapeHtml(item.conditionNote || '')}</div></div>
          <div class="brass-hint">成色为卖家自述，建议当面验书</div>
          <div class="meta-line secondary-meta"><span>首次发布 ${escapeHtml(view.publishedAt)}</span></div>
        </div>
        <div class="detail-section seller-section">
          <div class="seller-row">
            <img class="detail-avatar" src="${escapeHtml(view.sellerAvatar)}" alt="" />
            <div class="seller-info">
              <div class="seller-nickname">${escapeHtml(view.sellerName)}</div>
              <div class="seller-badges">
                ${view.sellerVerified ? '<span class="verified-text">本校已认证</span>' : ''}
                <span class="deal-count">已成交 ${view.completedDeals} 本</span>
              </div>
            </div>
            ${!isOwner && !readOnly ? `<a class="report-link" href="#/report?type=LISTING&id=${encodeURIComponent(item.id)}">举报</a>` : ''}
          </div>
        </div>
        <div class="safety-strip">在校内公共地点当面验书，确认无误再付款。平台不代收货款、不收取定金。</div>
        ${bookingNotice ? `<div class="booking-availability-note">${escapeHtml(bookingNotice)}</div>` : ''}
        <div class="action-spacer"></div>
        <div class="detail-action-bar">
          ${
            isOwner && canManage
              ? `<button class="bar-btn bar-secondary ${!canEdit ? 'bar-grow' : ''}" type="button" id="detail-my-listings">我的发布</button>${canEdit ? '<button class="bar-btn bar-primary" type="button" id="detail-edit">管理书目</button>' : ''}`
              : canBook
                ? '<button class="bar-btn bar-secondary bar-secondary-wide" type="button" id="detail-message">留言咨询</button><button class="bar-btn bar-primary bar-primary-wide" type="button" id="detail-booking">预约交易</button>'
                : readOnly
                  ? '<div class="readonly-action">账号当前为只读状态，暂不能留言或预约</div>'
                  : '<div class="readonly-action">当前状态不支持交易操作</div>'
          }
        </div>
      `;
      const galleryEl = document.getElementById('detail-gallery');
      if (galleryEl && images.length > 1) {
        galleryEl.addEventListener('scroll', () => {
          const index = Math.round(galleryEl.scrollLeft / Math.max(1, galleryEl.clientWidth));
          galleryEl.querySelectorAll('.gallery-dot').forEach((dot, i) => dot.classList.toggle('is-active', i === index));
        }, { passive: true });
      }
      document.getElementById('detail-my-listings')?.addEventListener('click', () => navigate('/my-listings'));
      document.getElementById('detail-edit')?.addEventListener('click', () => navigate(`/edit/${encodeURIComponent(item.id)}`));
      document.getElementById('detail-booking')?.addEventListener('click', () => navigate(`/booking/${encodeURIComponent(item.id)}`));
      const messageButton = document.getElementById('detail-message');
      messageButton?.addEventListener('click', async () => {
        if (messageButton.disabled) return;
        messageButton.disabled = true;
        messageButton.textContent = '正在打开…';
        try {
          const conversation = await api(`/listings/${encodeURIComponent(item.id)}/conversations`, { method: 'POST' });
          navigate(`/chat/${encodeURIComponent(conversation.id)}`);
        } catch (error) {
          toast(error.message || '暂时无法打开会话');
          messageButton.disabled = false;
          messageButton.textContent = '留言咨询';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('detail-content');
      if (!box) return;
      box.innerHTML = `<div class="state-card detail-state">
        <div class="state-symbol">!</div>
        <div class="state-title">暂时看不到这本书</div>
        <div class="state-copy">${escapeHtml(error.message || '请稍后重试')}</div>
        <button class="primary-button state-button" type="button" id="detail-retry">重新加载</button>
        <button class="secondary-button" type="button" id="detail-home">返回首页</button>
      </div>`;
      document.getElementById('detail-retry')?.addEventListener('click', () => renderRoute());
      document.getElementById('detail-home')?.addEventListener('click', () => navigate('/home'));
    }
  })();
}

/* ---------- Publish ---------- */

function clearObjectUrl(url) {
  try {
    URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
}

function renderPublish(seq) {
  clearObjectUrls();
  const readOnly = state.me?.status === 'BANNED';
  let selectedCategory = '';
  let selectedCondition = '';
  let photos = [];
  let idemKey = null;
  const categoryChips = CATEGORIES.map(
    (item) => `<div class="select-chip" data-category="${escapeHtml(item.key)}" role="button" tabindex="0">${escapeHtml(item.label)}</div>`,
  ).join('');
  const conditionOptions = ORIGINAL_CONDITIONS.map(
    (item) => `<div class="condition-option" data-level="${escapeHtml(item.key)}" role="button" tabindex="0">
      <img class="option-icon" src="${escapeHtml(item.icon)}" alt="" />
      <div class="option-body"><div class="option-label">${escapeHtml(item.label)}</div><div class="option-desc">${escapeHtml(item.description)}</div></div>
      <div class="option-radio"></div>
    </div>`,
  ).join('');

  setShell(
    `
    <div class="orig-ui">
      ${wxNav('发布书目 · 书巷')}
      <div class="page-shell publish-shell">
        <div class="publish-heading">发布一本旧书</div>
        <div class="publish-subheading">信息写清楚，下一位同学才能更快找到它。</div>
        ${readOnly ? '<div class="readonly-banner">账号已被封禁，当前不可发布书目；你仍可只读浏览首页与详情。</div>' : ''}
        <div class="publish-card" id="field-category">
          <div class="field-label"><span class="required">*</span> 书籍分类</div>
          <div class="field-help">请选择最符合的一类；默认不替你选择，避免误分类。</div>
          <div class="chip-grid" id="pub-category-chips">${categoryChips}</div>
          <div class="field-error" data-pub-error="category" style="display:none"></div>
        </div>
        <div class="publish-card" id="field-title">
          <div class="field-label"><span class="required">*</span> 书名</div>
          <input class="text-input field-input" id="pub-title" maxlength="40" placeholder="例如：高等数学（第七版）上册" autocomplete="off" />
          <div class="field-meta"><span class="field-help">建议包含版次、分册；最多 40 个字。</span><span id="pub-title-count">0 / 40</span></div>
          <div class="field-error" data-pub-error="title" style="display:none"></div>
        </div>
        <div class="publish-card" id="field-imageKeys">
          <div class="field-label"><span class="required">*</span> 书籍实拍图</div>
          <div class="field-help">至少 1 张、最多 4 张，第一张作为封面；请拍摄书本实物（封面、书脊与瑕疵处），不要使用网图。</div>
          <div class="photo-grid" id="pub-photos"></div>
          <input id="pub-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
          <div class="field-error" data-pub-error="imageKeys" style="display:none"></div>
        </div>
        <div class="price-fields">
          <div class="publish-card price-field" id="field-originalPrice">
            <div class="field-label"><span class="required">*</span> 原价</div>
            <div class="yuan-input"><span class="yuan-sign">¥</span><input class="text-input price-input" id="pub-original" inputmode="decimal" maxlength="7" placeholder="0.00" autocomplete="off" /></div>
            <div class="field-help">0.01–9999.99，最多两位小数</div>
            <div class="field-error" data-pub-error="originalPriceCents" style="display:none"></div>
          </div>
          <div class="publish-card price-field" id="field-price">
            <div class="field-label"><span class="required">*</span> 二手价</div>
            <div class="yuan-input"><span class="yuan-sign">¥</span><input class="text-input price-input" id="pub-price" inputmode="decimal" maxlength="7" placeholder="0.00" autocomplete="off" /></div>
            <div class="field-help">必须小于或等于原价</div>
            <div class="field-error" data-pub-error="priceCents" style="display:none"></div>
          </div>
        </div>
        <div class="publish-card" id="field-conditionLevel">
          <div class="field-label"><span class="required">*</span> 成色</div>
          <div class="field-help">成色是卖家自述，请按定义如实选择，建议当面验书。</div>
          <div class="condition-options" id="pub-condition-options">${conditionOptions}</div>
          <div class="field-error" data-pub-error="conditionLevel" style="display:none"></div>
        </div>
        <div class="publish-card" id="field-conditionNote">
          <div class="field-label"><span class="required">*</span> 书况说明</div>
          <div class="field-help">请说明划线/笔记、缺页/脱页、污渍破损、附件等情况，不要只写“九成新”。</div>
          <div class="low-condition-warning" id="pub-low-warning" style="display:none">你选择了“六成新及以下”，请在说明中具体写明瑕疵，例如缺页、脱页、污渍或大量书写。</div>
          <textarea class="textarea-input note-input" id="pub-note" maxlength="300" placeholder="例如：无划线笔记，封面有轻微磨损，无缺页；不含光盘。"></textarea>
          <div class="field-meta"><span class="field-help">去除首尾空白后需 10–300 字。</span><span id="pub-note-count">0 / 300</span></div>
          <div class="field-error" data-pub-error="conditionNote" style="display:none"></div>
        </div>
        <div class="publish-rules">
          <div class="rules-title">发布前请确认</div>
          <div class="rules-line">· 至少上传 1 张本人实拍图，信息真实，不发布盗版、非法出版物、违禁内容或重复刷屏。</div>
          <div class="rules-line">· 平台不提供担保、定金、支付或配送，请勿要求提前转账。</div>
          <div class="rules-line">· 发布文本会经后端内容安全适配器检测；本地默认 fake 适配器仅用于联调。</div>
        </div>
        <div class="feedback feedback-error" id="pub-feedback" style="display:none"></div>
        <button class="primary-button publish-submit" id="pub-submit" type="button" ${readOnly ? 'disabled' : ''}>发布书目</button>
      </div>
    </div>
  `,
    'publish',
  );

  const formIds = ['category', 'title', 'imageKeys', 'originalPriceCents', 'priceCents', 'conditionLevel', 'conditionNote'];
  const fieldBoxIds = {
    category: 'field-category',
    title: 'field-title',
    imageKeys: 'field-imageKeys',
    originalPriceCents: 'field-originalPrice',
    priceCents: 'field-price',
    conditionLevel: 'field-conditionLevel',
    conditionNote: 'field-conditionNote',
  };
  const titleInput = document.getElementById('pub-title');
  const originalInput = document.getElementById('pub-original');
  const priceInput = document.getElementById('pub-price');
  const noteInput = document.getElementById('pub-note');
  const fileInput = document.getElementById('pub-files');
  const photosBox = document.getElementById('pub-photos');
  const feedbackEl = document.getElementById('pub-feedback');
  const submitButton = document.getElementById('pub-submit');
  const lowWarning = document.getElementById('pub-low-warning');

  const resetIdem = () => {
    idemKey = null;
  };
  const clearErrors = () => {
    formIds.forEach((key) => {
      const errorEl = document.querySelector(`[data-pub-error="${key}"]`);
      if (errorEl) {
        errorEl.textContent = '';
        errorEl.style.display = 'none';
      }
    });
    feedbackEl.style.display = 'none';
  };
  const showErrors = (errors) => {
    let first = null;
    for (const [key, message] of Object.entries(errors)) {
      const errorEl = document.querySelector(`[data-pub-error="${key}"]`);
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.style.display = 'block';
        if (!first) first = fieldBoxIds[key];
      }
    }
    if (first) document.getElementById(first)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  document.getElementById('pub-category-chips').querySelectorAll('[data-category]').forEach((chip) => {
    const select = () => {
      selectedCategory = chip.dataset.category;
      resetIdem();
      document.querySelectorAll('#pub-category-chips .select-chip').forEach((node) => node.classList.toggle('select-chip-active', node === chip));
    };
    chip.addEventListener('click', select);
    chip.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        select();
      }
    });
  });
  document.getElementById('pub-condition-options').querySelectorAll('[data-level]').forEach((option) => {
    const select = () => {
      selectedCondition = option.dataset.level;
      resetIdem();
      document.querySelectorAll('#pub-condition-options .condition-option').forEach((node) => {
        const active = node === option;
        node.classList.toggle('condition-option-active', active);
        node.querySelector('.option-radio').textContent = active ? '✓' : '';
      });
      lowWarning.style.display = selectedCondition === 'FAIR_60_OR_BELOW' ? 'block' : 'none';
    };
    option.addEventListener('click', select);
    option.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        select();
      }
    });
  });
  titleInput.addEventListener('input', () => {
    document.getElementById('pub-title-count').textContent = `${safeLength(titleInput.value)} / 40`;
    resetIdem();
  });
  noteInput.addEventListener('input', () => {
    document.getElementById('pub-note-count').textContent = `${safeLength(noteInput.value)} / 300`;
    resetIdem();
  });
  [originalInput, priceInput].forEach((input) => input.addEventListener('input', resetIdem));

  const uploadPhoto = async (photo) => {
    photo.uploading = true;
    photo.failed = false;
    renderPhotos();
    try {
      const result = await uploadListingImage(photo.file);
      if (!photos.includes(photo)) return;
      photo.imageKey = result.imageKey;
      photo.uploading = false;
      photo.failed = false;
      resetIdem();
      renderPhotos();
    } catch (error) {
      if (!photos.includes(photo)) return;
      photo.uploading = false;
      photo.failed = true;
      renderPhotos();
      toast(error.message || '图片上传失败，请重试');
    }
  };
  const renderPhotos = () => {
    photosBox.innerHTML =
      photos
        .map((photo, index) => `<div class="photo-item">
          <img class="photo-thumb" src="${escapeHtml(photo.previewUrl)}" alt="实拍图 ${index + 1}" />
          ${index === 0 && !photo.uploading && !photo.failed ? '<div class="photo-cover-tag">封面</div>' : ''}
          ${photo.uploading ? '<div class="photo-mask"><span class="photo-mask-text">上传中…</span></div>' : ''}
          ${photo.failed ? `<div class="photo-mask photo-mask-failed" data-retry-photo="${index}"><span class="photo-mask-text">上传失败</span><span class="photo-mask-retry">点击重试</span></div>` : ''}
          ${!photo.uploading ? `<div class="photo-remove" data-remove-photo="${index}">×</div>` : ''}
        </div>`)
        .join('') +
      (photos.length < 4
        ? `<div class="photo-add" id="pub-add-photo"><div class="photo-add-icon">+</div><div class="photo-add-text">添加实拍图</div><div class="photo-add-count">${photos.length} / 4</div></div>`
        : '');
    photosBox.querySelectorAll('[data-remove-photo]').forEach((button) => {
      button.addEventListener('click', () => {
        const index = Number(button.dataset.removePhoto);
        const [removed] = photos.splice(index, 1);
        if (removed) {
          clearObjectUrl(removed.previewUrl);
          objectUrls.delete(removed.previewUrl);
        }
        resetIdem();
        renderPhotos();
      });
    });
    photosBox.querySelectorAll('[data-retry-photo]').forEach((mask) => {
      mask.addEventListener('click', () => {
        const photo = photos[Number(mask.dataset.retryPhoto)];
        if (photo) uploadPhoto(photo);
      });
    });
    document.getElementById('pub-add-photo')?.addEventListener('click', () => fileInput.click());
  };
  renderPhotos();

  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files || []);
    fileInput.value = '';
    if (!files.length) return;
    const remaining = 4 - photos.length;
    if (remaining <= 0) {
      toast('最多上传 4 张实拍图');
      return;
    }
    if (files.length > remaining) toast(`最多上传 4 张，本次已选择前 ${remaining} 张`);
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
      const photo = { file, previewUrl, imageKey: '', uploading: false, failed: false };
      photos.push(photo);
      resetIdem();
      uploadPhoto(photo);
    }
  });

  submitButton.addEventListener('click', async () => {
    if (readOnly) return;
    clearErrors();
    if (photos.some((photo) => photo.uploading)) {
      toast('图片还在上传中，请稍候');
      return;
    }
    if (photos.some((photo) => photo.failed)) {
      feedbackEl.textContent = '有图片上传失败，请点击图片重试或删除后重新发布';
      feedbackEl.style.display = 'block';
      return;
    }
    const originalPriceCents = parsePriceToCents(originalInput.value);
    const priceCents = parsePriceToCents(priceInput.value);
    const validation = validateListingInput({
      category: selectedCategory,
      title: titleInput.value,
      originalPriceCents,
      priceCents,
      conditionLevel: selectedCondition,
      conditionNote: noteInput.value,
      imageKeys: photos.map((photo) => photo.imageKey).filter(Boolean),
    });
    const errors = { ...validation.errors };
    if (originalPriceCents && priceCents && priceCents > originalPriceCents) {
      errors.priceCents = '二手价不能高于原价';
    }
    if (!validation.ok || Object.keys(errors).length) {
      showErrors(errors);
      return;
    }
    const key = idemKey || (idemKey = uuid());
    submitButton.disabled = true;
    submitButton.textContent = '发布中…';
    try {
      const listing = await api('/listings', {
        method: 'POST',
        body: validation.payload,
        headers: { 'Idempotency-Key': key },
      });
      toast('发布成功，已上架到书巷');
      clearObjectUrls();
      if (seq === state.renderSeq) navigate(`/detail/${encodeURIComponent(listing.id)}`);
    } catch (error) {
      feedbackEl.textContent = error.message || '发布失败，请稍后重试';
      feedbackEl.style.display = 'block';
      submitButton.disabled = false;
      submitButton.textContent = '发布书目';
    }
  });
}

/* ---------- My listings / listing edit ---------- */

function mineStatusTone(status) {
  if (status === 'ON_SALE') return 'sale';
  if (status === 'DELISTED' || status === 'FORCE_DELISTED') return 'delisted';
  return 'closed';
}

function renderMyListings(seq) {
  setShell(`<div class="orig-ui">${wxNav('我的发布', { backHref: '#/profile' })}<div class="page-shell mine-shell" id="my-listings-content"><div class="mine-state"><div class="mine-state-title">正在整理你的书目…</div><div class="mine-state-copy">加载中，请稍候。</div></div></div></div>`);
  (async () => {
    try {
      const [me, mine] = await Promise.all([api('/me'), api('/me/listings?limit=50')]);
      if (seq !== state.renderSeq) return;
      state.me = me;
      const listings = Array.isArray(mine?.items) ? mine.items : [];
      const canWrite = me.status === 'ACTIVE';
      const readOnly = !canWrite;
      const box = document.getElementById('my-listings-content');
      if (!box) return;
      const cards = listings
        .map((item) => {
          const status = item.status || '';
          const editable = canWrite && (status === 'ON_SALE' || status === 'DELISTED');
          const canDelist = canWrite && status === 'ON_SALE';
          const canRelist = canWrite && status === 'DELISTED';
          const closed = status === 'FORCE_DELISTED' || status === 'REMOVED';
          const tone = mineStatusTone(status);
          const price = originalPriceView(item.priceCents, item.originalPriceCents);
          const rawCover = item.coverImageKey || (Array.isArray(item.imageKeys) && item.imageKeys.length ? item.imageKeys[0] : '');
          const cover = imageUrlFor(rawCover) || resolveBookCover(item.title, item.category);
          const actions = [];
          if (editable) actions.push(`<div class="row-action" data-ml-action="edit" data-id="${escapeHtml(item.id)}" role="button" tabindex="0">编辑</div>`);
          if (canDelist) actions.push(`<div class="row-action row-action-warn" data-ml-action="delist" data-id="${escapeHtml(item.id)}" role="button" tabindex="0">下架</div>`);
          if (canRelist) actions.push(`<div class="row-action row-action-primary" data-ml-action="relist" data-id="${escapeHtml(item.id)}" role="button" tabindex="0">重新上架</div>`);
          let bottom = '';
          if (actions.length) {
            bottom = `<div class="mine-actions">${actions.join('')}</div>`;
          } else if (closed) {
            bottom = `<div class="mine-actions readonly-row"><span>平台处置记录长期保留且只读，不能编辑、重新上架或删除</span><a class="row-action row-action-primary" href="#/enforcement">查看处置与申诉</a></div>`;
          } else {
            let hint = '当前状态不可编辑或上下架';
            if (status === 'SOLD') hint = '已售出，不可编辑或重新上架';
            else if (status === 'RESERVATION_PENDING' || status === 'RESERVED') hint = '预约处理中，暂不可编辑或下架';
            bottom = `<div class="mine-actions readonly-row"><span>${escapeHtml(hint)}</span></div>`;
          }
          return `<div class="mine-card" data-id="${escapeHtml(item.id)}">
            <a class="mine-card-top" href="#/detail/${encodeURIComponent(item.id)}">
              <img class="mine-cover" src="${escapeHtml(cover)}" alt="" />
              <div class="mine-info">
                <div class="mine-status-row"><span class="mine-status status-${tone}">${escapeHtml(originalStatus(status))}</span><span class="mine-condition">${escapeHtml(originalCondition(item.conditionLevel).label)}</span></div>
                <div class="mine-title">${escapeHtml(item.title)}</div>
                <div class="mine-price-row"><span class="mine-price">${price.priceText}</span><span class="mine-original ${price.originalStruck ? 'price-struck' : ''}">${price.originalText}</span></div>
              </div>
            </a>
            ${bottom}
          </div>`;
        })
        .join('');
      box.innerHTML = `
        <div class="mine-heading">我的发布</div>
        <div class="mine-subheading">管理你发布过的全部书目；当前状态以服务端为准。</div>
        ${readOnly ? '<div class="readonly-banner">账号已被封禁，当前仅可只读查看书目与状态，不能编辑、下架或重新上架。</div>' : ''}
        <div class="feedback feedback-error" id="ml-feedback" style="display:none"></div>
        ${
          listings.length
            ? `<div class="mine-list">${cards}</div><div class="list-footer">已展示全部书目</div>`
            : `<div class="mine-state"><div class="mine-state-symbol soft">书</div><div class="mine-state-title">还没有发布过书目</div><div class="mine-state-copy">把闲置的教材或课外书发布出来，等一位需要的同学。</div><button class="primary-button" type="button" id="ml-go-publish">去发布第一本书</button></div>`
        }
      `;
      document.getElementById('ml-go-publish')?.addEventListener('click', () => navigate('/publish'));
      const feedbackEl = document.getElementById('ml-feedback');
      box.querySelectorAll('[data-ml-action]').forEach((node) => {
        const run = () => {
          const id = node.dataset.id;
          const action = node.dataset.mlAction;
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
        };
        node.addEventListener('click', run);
        node.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            run();
          }
        });
      });
      if (feedbackEl) feedbackEl.style.display = 'none';
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('my-listings-content');
      if (!box) return;
      box.innerHTML = `<div class="mine-state"><div class="mine-state-symbol">!</div><div class="mine-state-title">我的发布没有加载成功</div><div class="mine-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="ml-retry">重新加载</button></div>`;
      document.getElementById('ml-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function renderListingEdit(seq, id) {
  if (!id) {
    navigate('/my-listings');
    return;
  }
  setShell(`<div class="orig-ui">${wxNav('编辑书目', { backHref: `#/detail/${encodeURIComponent(id)}` })}<div class="page-shell publish-shell" id="listing-edit-content"><div class="publish-card edit-state">正在读取书目信息…</div></div></div>`);
  const localUrls = new Set();
  (async () => {
    try {
      const item = await api(`/listings/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('listing-edit-content');
      if (!box) return;
      const isOwner = state.me?.id === item.seller?.id;
      const readOnly = state.me?.status === 'BANNED';
      const editableStatus = item.status === 'ON_SALE' || item.status === 'DELISTED';
      if (!isOwner) {
        box.innerHTML = `<div class="publish-card edit-state"><div class="edit-state-title">无法编辑这本书</div><div class="edit-state-copy">只能编辑自己发布的旧书。</div><button class="primary-button" type="button" id="edit-back">返回上一页</button></div>`;
        document.getElementById('edit-back')?.addEventListener('click', () => navigate('/my-listings'));
        return;
      }
      if (!editableStatus || readOnly) {
        box.innerHTML = `<div class="publish-card edit-state"><div class="edit-state-title">无法编辑这本书</div><div class="edit-state-copy">当前书目状态为「${escapeHtml(originalStatus(item.status))}」${readOnly ? '，账号当前为只读状态' : ''}，不可编辑。</div><button class="primary-button" type="button" id="edit-back">返回上一页</button></div>`;
        document.getElementById('edit-back')?.addEventListener('click', () => navigate(`/detail/${encodeURIComponent(id)}`));
        return;
      }
      let selectedCategory = item.category || '';
      let selectedCondition = item.conditionLevel || '';
      const rawKeys = Array.isArray(item.imageKeys) && item.imageKeys.length ? item.imageKeys : item.coverImageKey ? [item.coverImageKey] : [];
      const photos = [];
      for (const key of rawKeys) {
        const previewUrl = imageUrlFor(key);
        if (previewUrl) photos.push({ file: null, previewUrl, imageKey: key, uploading: false, failed: false, existing: true });
      }
      const categoryChips = CATEGORIES.map(
        (cat) => `<div class="select-chip ${cat.key === selectedCategory ? 'select-chip-active' : ''}" data-edit-category="${escapeHtml(cat.key)}" role="button" tabindex="0">${escapeHtml(cat.label)}</div>`,
      ).join('');
      const conditionOptions = ORIGINAL_CONDITIONS.map(
        (cond) => `<div class="condition-option ${cond.key === selectedCondition ? 'condition-option-active' : ''}" data-edit-level="${escapeHtml(cond.key)}" role="button" tabindex="0">
          <img class="option-icon" src="${escapeHtml(cond.icon)}" alt="" />
          <div class="option-body"><div class="option-label">${escapeHtml(cond.label)}</div><div class="option-desc">${escapeHtml(cond.description)}</div></div>
          <div class="option-radio">${cond.key === selectedCondition ? '✓' : ''}</div>
        </div>`,
      ).join('');
      const statusNotice =
        item.status === 'ON_SALE'
          ? '当前状态：在售。保存后公开展示会立即更新。'
          : '当前状态：已下架。保存后仍保持下架，不会自动上架。';
      box.innerHTML = `
        <div class="publish-heading">编辑书目</div>
        <div class="publish-subheading">保存后公开展示会刷新，首次发布时间与书目编号保持不变。</div>
        ${readOnly ? '<div class="readonly-banner">账号已被封禁，当前不可编辑书目；你仍可只读查看。</div>' : ''}
        <div class="status-note">${escapeHtml(statusNotice)}</div>
        <div class="publish-card" id="field-category">
          <div class="field-label"><span class="required">*</span> 书籍分类</div>
          <div class="chip-grid" id="ed-category-chips">${categoryChips}</div>
          <div class="field-error" data-ed-error="category" style="display:none"></div>
        </div>
        <div class="publish-card" id="field-title">
          <div class="field-label"><span class="required">*</span> 书名</div>
          <input class="text-input field-input" id="ed-title" maxlength="40" value="${escapeHtml(item.title)}" placeholder="请填写书名" autocomplete="off" />
          <div class="field-meta"><span class="field-help">最多 40 个字，建议包含版次/分册。</span><span id="ed-title-count">${safeLength(item.title)} / 40</span></div>
          <div class="field-error" data-ed-error="title" style="display:none"></div>
        </div>
        <div class="publish-card" id="field-imageKeys">
          <div class="field-label"><span class="required">*</span> 书籍实拍图</div>
          <div class="field-help">至少 1 张、最多 4 张，第一张作为封面；请拍摄书本实物（封面、书脊与瑕疵处），不要使用网图。</div>
          <div class="photo-grid" id="ed-photos"></div>
          <input id="ed-files" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
          <div class="field-error" data-ed-error="imageKeys" style="display:none"></div>
        </div>
        <div class="price-fields">
          <div class="publish-card price-field" id="field-originalPrice">
            <div class="field-label"><span class="required">*</span> 原价</div>
            <div class="yuan-input"><span class="yuan-sign">¥</span><input class="text-input price-input" id="ed-original" inputmode="decimal" maxlength="7" value="${(item.originalPriceCents / 100).toFixed(2)}" placeholder="0.00" autocomplete="off" /></div>
            <div class="field-help">0.01–9999.99，最多两位小数</div>
            <div class="field-error" data-ed-error="originalPriceCents" style="display:none"></div>
          </div>
          <div class="publish-card price-field" id="field-price">
            <div class="field-label"><span class="required">*</span> 二手价</div>
            <div class="yuan-input"><span class="yuan-sign">¥</span><input class="text-input price-input" id="ed-price" inputmode="decimal" maxlength="7" value="${(item.priceCents / 100).toFixed(2)}" placeholder="0.00" autocomplete="off" /></div>
            <div class="field-help">必须小于或等于原价</div>
            <div class="field-error" data-ed-error="priceCents" style="display:none"></div>
          </div>
        </div>
        <div class="publish-card" id="field-conditionLevel">
          <div class="field-label"><span class="required">*</span> 成色</div>
          <div class="condition-options" id="ed-condition-options">${conditionOptions}</div>
          <div class="field-error" data-ed-error="conditionLevel" style="display:none"></div>
        </div>
        <div class="publish-card" id="field-conditionNote">
          <div class="field-label"><span class="required">*</span> 书况说明</div>
          <div class="low-condition-warning" id="ed-low-warning" style="${selectedCondition === 'FAIR_60_OR_BELOW' ? '' : 'display:none'}">你选择了“六成新及以下”，请在说明中具体写明瑕疵。</div>
          <textarea class="textarea-input note-input" id="ed-note" maxlength="300" placeholder="请具体说明笔记、缺页、磨损、附件等情况">${escapeHtml(item.conditionNote || '')}</textarea>
          <div class="field-meta"><span class="field-help">去除首尾空白后需 10–300 字。</span><span id="ed-note-count">${safeLength(item.conditionNote || '')} / 300</span></div>
          <div class="field-error" data-ed-error="conditionNote" style="display:none"></div>
        </div>
        <div class="feedback feedback-error" id="ed-feedback" style="display:none"></div>
        <button class="primary-button publish-submit" id="ed-submit" type="button">保存修改</button>
        <button class="secondary-button edit-cancel" id="ed-cancel" type="button">取消返回</button>
      `;
      const contentIds = ['category', 'title', 'imageKeys', 'originalPriceCents', 'priceCents', 'conditionLevel', 'conditionNote'];
      const titleInput = document.getElementById('ed-title');
      const originalInput = document.getElementById('ed-original');
      const priceInput = document.getElementById('ed-price');
      const noteInput = document.getElementById('ed-note');
      const fileInput = document.getElementById('ed-files');
      const photosBox = document.getElementById('ed-photos');
      const feedbackEl = document.getElementById('ed-feedback');
      const submitButton = document.getElementById('ed-submit');
      const lowWarning = document.getElementById('ed-low-warning');
      const clearErrors = () => {
        contentIds.forEach((key) => {
          const el = document.querySelector(`[data-ed-error="${key}"]`);
          if (el) {
            el.textContent = '';
            el.style.display = 'none';
          }
        });
        feedbackEl.style.display = 'none';
      };
      const showErrors = (errors) => {
        for (const [key, message] of Object.entries(errors)) {
          const el = document.querySelector(`[data-ed-error="${key}"]`);
          if (el) {
            el.textContent = message;
            el.style.display = 'block';
          }
        }
      };
      document.getElementById('ed-category-chips').querySelectorAll('[data-edit-category]').forEach((chip) => {
        const select = () => {
          selectedCategory = chip.dataset.editCategory;
          document.querySelectorAll('#ed-category-chips .select-chip').forEach((n) => n.classList.toggle('select-chip-active', n === chip));
        };
        chip.addEventListener('click', select);
        chip.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            select();
          }
        });
      });
      document.getElementById('ed-condition-options').querySelectorAll('[data-edit-level]').forEach((option) => {
        const select = () => {
          selectedCondition = option.dataset.editLevel;
          document.querySelectorAll('#ed-condition-options .condition-option').forEach((n) => {
            const active = n === option;
            n.classList.toggle('condition-option-active', active);
            n.querySelector('.option-radio').textContent = active ? '✓' : '';
          });
          lowWarning.style.display = selectedCondition === 'FAIR_60_OR_BELOW' ? 'block' : 'none';
        };
        option.addEventListener('click', select);
        option.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            select();
          }
        });
      });
      titleInput.addEventListener('input', () => {
        document.getElementById('ed-title-count').textContent = `${safeLength(titleInput.value)} / 40`;
      });
      noteInput.addEventListener('input', () => {
        document.getElementById('ed-note-count').textContent = `${safeLength(noteInput.value)} / 300`;
      });
      const uploadPhoto = async (photo) => {
        photo.uploading = true;
        photo.failed = false;
        renderPhotos();
        try {
          const result = await uploadListingImage(photo.file);
          if (!photos.includes(photo)) return;
          photo.imageKey = result.imageKey;
          photo.uploading = false;
          renderPhotos();
        } catch (error) {
          if (!photos.includes(photo)) return;
          photo.uploading = false;
          photo.failed = true;
          renderPhotos();
          toast(error.message || '图片上传失败，请重试');
        }
      };
      const renderPhotos = () => {
        photosBox.innerHTML =
          photos
            .map((photo, index) => `<div class="photo-item">
              <img class="photo-thumb" src="${escapeHtml(photo.previewUrl)}" alt="实拍图 ${index + 1}" />
              ${index === 0 && !photo.uploading && !photo.failed ? '<div class="photo-cover-tag">封面</div>' : ''}
              ${photo.uploading ? '<div class="photo-mask"><span class="photo-mask-text">上传中…</span></div>' : ''}
              ${photo.failed ? `<div class="photo-mask photo-mask-failed" data-retry-photo="${index}"><span class="photo-mask-text">上传失败</span><span class="photo-mask-retry">点击重试</span></div>` : ''}
              ${!photo.uploading ? `<div class="photo-remove" data-remove-photo="${index}">×</div>` : ''}
            </div>`)
            .join('') +
          (photos.length < 4 && !submitButton.disabled
            ? `<div class="photo-add" id="ed-add-photo"><div class="photo-add-icon">+</div><div class="photo-add-text">添加实拍图</div><div class="photo-add-count">${photos.length} / 4</div></div>`
            : '');
        photosBox.querySelectorAll('[data-remove-photo]').forEach((button) => {
          button.addEventListener('click', () => {
            const index = Number(button.dataset.removePhoto);
            const [removed] = photos.splice(index, 1);
            if (removed && removed.file) {
              clearObjectUrl(removed.previewUrl);
              localUrls.delete(removed.previewUrl);
            }
            renderPhotos();
          });
        });
        photosBox.querySelectorAll('[data-retry-photo]').forEach((mask) => {
          mask.addEventListener('click', () => {
            const photo = photos[Number(mask.dataset.retryPhoto)];
            if (photo?.file) uploadPhoto(photo);
          });
        });
        document.getElementById('ed-add-photo')?.addEventListener('click', () => fileInput.click());
      };
      renderPhotos();
      fileInput.addEventListener('change', () => {
        const files = Array.from(fileInput.files || []);
        fileInput.value = '';
        if (!files.length) return;
        const remaining = 4 - photos.length;
        if (remaining <= 0) {
          toast('最多上传 4 张实拍图');
          return;
        }
        if (files.length > remaining) toast(`最多上传 4 张，本次已选择前 ${remaining} 张`);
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
          const photo = { file, previewUrl, imageKey: '', uploading: false, failed: false };
          photos.push(photo);
          uploadPhoto(photo);
        }
      });
      document.getElementById('ed-cancel')?.addEventListener('click', () => navigate(`/detail/${encodeURIComponent(id)}`));
      submitButton.addEventListener('click', async () => {
        clearErrors();
        if (photos.some((photo) => photo.uploading)) {
          toast('图片还在上传中，请稍候');
          return;
        }
        if (photos.some((photo) => photo.failed)) {
          feedbackEl.textContent = '有图片上传失败，请点击图片重试或删除后重新保存';
          feedbackEl.style.display = 'block';
          return;
        }
        const originalPriceCents = parsePriceToCents(originalInput.value);
        const priceCents = parsePriceToCents(priceInput.value);
        const validation = validateListingInput({
          category: selectedCategory,
          title: titleInput.value,
          originalPriceCents,
          priceCents,
          conditionLevel: selectedCondition,
          conditionNote: noteInput.value,
          imageKeys: photos.map((photo) => photo.imageKey).filter(Boolean),
        });
        const errors = { ...validation.errors };
        if (originalPriceCents && priceCents && priceCents > originalPriceCents) errors.priceCents = '二手价不能高于原价';
        if (!validation.ok || Object.keys(errors).length) {
          showErrors(errors);
          return;
        }
        submitButton.disabled = true;
        submitButton.textContent = '保存中…';
        try {
          await api(`/listings/${encodeURIComponent(id)}`, { method: 'PUT', body: validation.payload });
          for (const url of localUrls) clearObjectUrl(url);
          localUrls.clear();
          toast('修改已保存');
          if (seq === state.renderSeq) navigate(`/detail/${encodeURIComponent(id)}`);
        } catch (error) {
          feedbackEl.textContent = error.message || '保存失败，请重试';
          feedbackEl.style.display = 'block';
          submitButton.disabled = false;
          submitButton.textContent = '保存修改';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('listing-edit-content');
      if (!box) return;
      box.innerHTML = `<div class="publish-card edit-state"><div class="edit-state-title">无法编辑这本书</div><div class="edit-state-copy">${escapeHtml(error.message || '加载失败，请稍后重试')}</div><button class="primary-button" type="button" id="edit-retry">重新加载</button><button class="secondary-button" type="button" id="edit-back">返回上一页</button></div>`;
      document.getElementById('edit-retry')?.addEventListener('click', () => renderRoute());
      document.getElementById('edit-back')?.addEventListener('click', () => navigate('/my-listings'));
    }
  })();
}

/* ---------- Messages & chat ---------- */

function originalMessageTime(iso) {
  if (!iso) return '';
  const parts = shanghaiParts(iso);
  if (!parts) return '';
  return `${parts.monthDay} ${parts.time}`;
}

function originalConversationCardHtml(conv, role = '') {
  const listing = conv.listing || {};
  const counterpart = conv.counterpart || {};
  const cover = imageUrlFor(listing.coverImageKey) || resolveBookCover(listing.title, listing.category);
  const status = listing.status || '';
  const statusTone = status === 'ON_SALE' ? 'status-on' : status === 'RESERVED' || status === 'RESERVATION_PENDING' ? 'status-wait' : 'status-off';
  const hasUnread = Number(conv.unreadCount) > 0;
  const unreadText = Number(conv.unreadCount) > 99 ? '99+' : String(conv.unreadCount || '');
  return `<a class="conversation-card ${hasUnread ? 'conversation-unread' : ''}" href="#/chat/${encodeURIComponent(conv.id)}">
    ${hasUnread ? '<div class="conversation-accent"></div>' : ''}
    <div class="conversation-avatar-wrap">
      <div class="conversation-avatar-ring"><img class="conversation-avatar" src="${escapeHtml(originalAvatarUrl(counterpart.avatarKey))}" alt="" /></div>
      ${hasUnread ? `<div class="unread-dot">${escapeHtml(unreadText)}</div>` : ''}
    </div>
    <div class="conversation-main">
      <div class="conversation-top">
        <span class="conversation-name">${escapeHtml(counterpart.nickname || '同学')}</span>
        <span class="conversation-time">${escapeHtml(originalMessageTime(conv.lastEntryAt || conv.createdAt))}</span>
      </div>
      <div class="conversation-preview ${hasUnread ? 'conversation-preview-unread' : ''}">${escapeHtml(conv.lastEntryPreview || '暂无消息')}</div>
      <div class="conversation-listing">
        <img class="conversation-cover" src="${escapeHtml(cover)}" alt="" />
        <div class="conversation-listing-info">
          <div class="conversation-book-title">${escapeHtml(listing.title || '关联书目')}</div>
          <div class="conversation-book-meta">
            <span class="conversation-price">${formatPrice(listing.priceCents ?? 0)}</span>
            <span class="conversation-status status-chip ${statusTone}">${escapeHtml(originalStatus(status))}</span>
          </div>
        </div>
        <div class="conversation-go"><span class="icon-arrow conversation-arrow"></span></div>
      </div>
    </div>
  </a>`;
}

function renderMessages(seq) {
  setShell(
    `<div class="orig-ui">${wxNav('消息')}<div id="messages-root"><div class="messages-page"><div class="messages-board"><div class="board-top"><span class="board-eyebrow">收件箱</span><span class="board-status">正在整理…</span></div></div>${originalSkeletonList()}</div></div></div>`,
    'messages',
  );
  (async () => {
    try {
      const { data, meta } = await apiEnvelope('/conversations?limit=20');
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      state.totalUnread = Number(meta?.totalUnread) || 0;
      updateMessagesBadge();
      let activeFilter = 'ALL';
      const root = document.getElementById('messages-root');
      if (!root) return;
      const paint = () => {
        const unreadConversationCount = items.filter((item) => Number(item.unreadCount) > 0).length;
        const filters = [
          { key: 'ALL', label: '全部', count: String(items.length) },
          { key: 'UNREAD', label: '未读', count: String(unreadConversationCount) },
        ];
        const visibleItems = activeFilter === 'UNREAD' ? items.filter((item) => Number(item.unreadCount) > 0) : items;
        const readOnly = state.me?.status === 'BANNED';
        const boardStatus = state.totalUnread > 0 ? '有新留言待查看' : '留言都已看过';
        root.innerHTML = `
          <div class="messages-page">
            <div class="messages-board">
              <div class="board-motif"><div class="board-ring board-ring-outer"></div><div class="board-ring board-ring-inner"></div></div>
              <div class="board-top"><span class="board-eyebrow">收件箱</span><span class="board-status">${boardStatus}</span></div>
              <div class="board-metrics">
                <div class="board-metric"><span class="board-label">未读留言</span><div class="board-number-row"><span class="board-number">${state.totalUnread}</span><span class="board-unit">条</span></div></div>
                <div class="board-divider"></div>
                <div class="board-metric"><span class="board-label">进行中会话</span><div class="board-number-row"><span class="board-number">${items.length}</span><span class="board-unit">个</span></div></div>
              </div>
              <div class="board-tagline">围绕每本旧书的留言，都在这里继续。</div>
            </div>
            ${readOnly ? '<div class="readonly-banner">账号已被封禁，当前仅可只读查看会话与历史消息，不能发送新消息。</div>' : ''}
            ${
              !items.length
                ? `<div class="state-card empty-card fade-in">
                    <div class="state-symbol soft">信</div>
                    <div class="state-title">还没有留言</div>
                    <div class="state-copy">去首页看看书吧。遇到想了解的书，可以在详情页给卖家留言。</div>
                    <button class="primary-button state-button" type="button" id="messages-go-home">去首页看看书</button>
                  </div>`
                : `<div class="filter-row">
                    ${filters.map((f) => `<div class="filter-pill ${activeFilter === f.key ? 'filter-pill-active' : ''}" data-filter="${f.key}" role="button" tabindex="0"><span class="filter-pill-label">${f.label}</span><span class="filter-pill-count">${f.count}</span></div>`).join('')}
                    <span class="filter-hint">${activeFilter === 'UNREAD' ? '只看有未读的会话' : '按最近留言排序'}</span>
                  </div>
                  ${
                    visibleItems.length
                      ? `<div class="conversation-list">${visibleItems.map((conv) => originalConversationCardHtml(conv)).join('')}</div>
                         <div class="list-footer">已展示全部会话</div>
                         <div class="messages-tip"><div class="tip-mark">笺</div><div class="tip-body"><div class="tip-title">留言小贴士</div><div class="tip-copy">在书籍详情页给卖家留言，约定时间与地点；生成的预约卡片也会出现在会话里。</div></div></div>`
                      : `<div class="filter-empty"><div class="filter-empty-mark">阅</div><div class="filter-empty-title">没有未读留言</div><div class="filter-empty-copy">所有会话都已看过，新的留言会第一时间出现在这里。</div><div class="filter-empty-action" data-filter="ALL" role="button" tabindex="0">查看全部会话</div></div>`
                  }`
            }
          </div>
        `;
        root.querySelectorAll('[data-filter]').forEach((node) => {
          const apply = () => {
            activeFilter = node.dataset.filter;
            paint();
          };
          node.addEventListener('click', apply);
          node.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              apply();
            }
          });
        });
        document.getElementById('messages-go-home')?.addEventListener('click', () => navigate('/home'));
      };
      paint();
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const root = document.getElementById('messages-root');
      if (!root) return;
      root.innerHTML = `<div class="messages-page">${originalStateCard({
        title: '消息列表没有加载成功',
        copy: error.message || '请稍后重试',
        buttonLabel: '重新加载',
        buttonId: 'messages-retry',
      })}</div>`;
      document.getElementById('messages-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function chatEntryHtml(entry, myId, counterpartName, counterpartAvatar, myAvatar, listing) {
  if (entry.kind === 'RESERVATION_CARD') {
    const card = entry.cardSnapshot || {};
    const start = shanghaiParts(card.slotStart);
    const end = shanghaiParts(card.slotEnd);
    const hasCard = card && typeof card === 'object' && (card.slotStart || card.locationName || card.status);
    return `<div class="reservation-entry" data-entry-id="${escapeHtml(entry.id)}">
      ${hasCard ? `<div class="reservation-card">
        <div class="reservation-card-head"><span class="reservation-card-kicker">预约卡片 · 只读</span><span class="reservation-card-status">${escapeHtml(reservationStatusLabel(card.status))}</span></div>
        <div class="reservation-card-title">线下验书预约</div>
        <div class="reservation-line"><span class="reservation-label">开始时间</span><span>${escapeHtml(start ? `${start.date} ${start.time}` : '—')}</span></div>
        <div class="reservation-line"><span class="reservation-label">结束时间</span><span>${escapeHtml(end ? `${end.date} ${end.time}` : '—')}</span></div>
        <div class="reservation-line"><span class="reservation-label">地点</span><span>${escapeHtml(card.locationName || '以预约为准')}</span></div>
        <div class="reservation-line"><span class="reservation-label">备注</span><span>${escapeHtml(card.note || '未填写')}</span></div>
        <div class="reservation-footnote">本卡片为提交时快照，当前状态以顶部书目状态与我的预约为准，不可编辑或删除。</div>
      </div>` : '<div class="reservation-fallback">系统预约卡片（只读）</div>'}
      <div class="system-entry-time">${escapeHtml(originalMessageTime(entry.createdAt))}</div>
    </div>`;
  }
  const mine = entry.actorUserId === myId;
  const avatar = mine ? myAvatar : counterpartAvatar;
  return `<div class="message-row ${mine ? 'message-row-mine' : 'message-row-other'}" data-entry-id="${escapeHtml(entry.id)}">
    ${mine ? '' : `<img class="message-avatar message-avatar-other" src="${escapeHtml(avatar)}" alt="" />`}
    <div class="message-content">
      <div class="message-bubble"><div class="message-body">${escapeHtml(entry.body || '')}</div></div>
      <div class="message-time">${escapeHtml(originalMessageTime(entry.createdAt))}</div>
      ${entry.kind === 'TEXT' && !mine && state.me?.status !== 'BANNED' ? `<a class="message-report" href="#/report?type=MESSAGE&id=${encodeURIComponent(entry.id)}">举报此消息</a>` : ''}
    </div>
    ${mine ? `<img class="message-avatar message-avatar-mine" src="${escapeHtml(avatar)}" alt="" />` : ''}
  </div>`;
}

function renderChat(seq, conversationId) {
  if (!conversationId) {
    navigate('/messages');
    return;
  }
  app.innerHTML = `<div class="screen chat-screen-host"><div class="orig-ui chat-ui">${wxNav('留言咨询 · 书巷', { backHref: '#/messages' })}<div class="chat-shell" id="chat-shell"><div class="chat-scroll"><div class="chat-scroll-content"><div class="chat-loading"><span>正在加载历史消息…</span></div></div></div></div></div></div>`;
  (async () => {
    try {
      const { data, meta } = await apiEnvelope(`/conversations/${encodeURIComponent(conversationId)}/entries?limit=100`);
      if (seq !== state.renderSeq) return;
      const conversation = meta?.conversation || {};
      const entries = Array.isArray(data?.items) ? data.items.slice() : [];
      const counterpart = conversation.counterpart || { nickname: '同学', avatarKey: 'avatar_default' };
      const counterpartName = counterpart.nickname || '同学';
      const counterpartAvatar = originalAvatarUrl(counterpart.avatarKey);
      const myAvatar = originalAvatarUrl(state.me?.avatarKey);
      const listing = conversation.listing || {};
      const myId = state.me?.id;
      const readOnly = state.me?.status === 'BANNED';
      let lastEntryId = entries.length ? entries[entries.length - 1].id : null;
      let pollTimer = null;
      let sending = false;
      let pendingSend = null;
      const listingCover = imageUrlFor(listing.coverImageKey) || resolveBookCover(listing.title, listing.category);
      const shell = document.getElementById('chat-shell');
      if (!shell) return;
      const rowsHtml = () =>
        entries.length
          ? `<div class="chat-messages">${entries.map((entry) => chatEntryHtml(entry, myId, counterpartName, counterpartAvatar, myAvatar, listing)).join('')}</div>`
          : `<div class="chat-empty"><div class="chat-empty-icon">信</div><div class="chat-empty-title">还没有消息</div><div class="chat-empty-copy">发一条文字消息，和同学打个招呼吧。</div></div>`;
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
      shell.innerHTML = `
        <div class="chat-top">
          <a class="chat-listing-card chat-listing-link" href="#/detail/${encodeURIComponent(listing.id || '')}">
            <img class="chat-listing-cover" src="${escapeHtml(listingCover)}" alt="" />
            <div class="chat-listing-main">
              <div class="chat-peer-line">
                <img class="chat-peer-avatar" src="${escapeHtml(counterpartAvatar)}" alt="" />
                <span class="chat-peer-name">${escapeHtml(counterpartName)}</span>
                <span class="chat-listing-hint">查看书目 ›</span>
              </div>
              <div class="chat-listing-title">${escapeHtml(listing.title || '关联书目')}</div>
              <div class="chat-listing-meta">
                <span class="chat-listing-price">${formatPrice(listing.priceCents ?? 0)}</span>
                <span class="chat-listing-status status-${escapeHtml(listing.status || '')}">${escapeHtml(originalStatus(listing.status))}</span>
              </div>
            </div>
          </a>
          ${!readOnly && counterpart.id ? `<div class="chat-report-row"><a class="chat-report-link" href="#/report?type=USER&id=${encodeURIComponent(counterpart.id)}">举报对方</a><span class="chat-report-hint">举报仅提交给授权运营，不通知对方，原文仅你与运营可见</span></div>` : ''}
        </div>
        <div class="chat-scroll" id="chat-scroll">
          <div class="chat-scroll-content" id="chat-messages-box">${rowsHtml()}</div>
        </div>
        <div class="composer-shell">
          <div class="feedback feedback-error" id="chat-feedback" style="display:none"></div>
          ${readOnly ? '<div class="send-blocked-notice">账号已被封禁，当前仅可查看历史消息，不能发送新消息。</div>' : ''}
          <div class="composer-row">
            <textarea class="composer-input" id="chat-input" rows="1" maxlength="500" placeholder="${readOnly ? '当前不可发送消息' : '输入文字消息，最多 500 字…'}" ${readOnly ? 'disabled' : ''}></textarea>
            <button class="composer-send" id="chat-send" type="button" ${readOnly ? 'disabled' : ''}>发送</button>
          </div>
          <div class="composer-meta"><span>${readOnly ? '账号当前为只读状态' : '仅文字消息；超时重试不重复发送'}</span><span id="chat-count">0 / 500</span></div>
        </div>
      `;
      const scroller = document.getElementById('chat-scroll');
      const scrollBottom = () => {
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      };
      const paintMessages = () => {
        const box = document.getElementById('chat-messages-box');
        if (box) box.innerHTML = rowsHtml();
        scrollBottom();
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
              paintMessages();
              markRead(lastEntryId);
            }
          }
        } catch {
          /* 轮询失败保留现有消息，下一轮重试 */
        }
        if (seq === state.renderSeq) pollTimer = window.setTimeout(poll, 4000);
        else if (pollTimer) window.clearTimeout(pollTimer);
      };
      pollTimer = window.setTimeout(poll, 4000);

      if (!readOnly) {
        const input = document.getElementById('chat-input');
        const sendButton = document.getElementById('chat-send');
        const countEl = document.getElementById('chat-count');
        const feedbackEl = document.getElementById('chat-feedback');
        input.addEventListener('input', () => {
          countEl.textContent = `${safeLength(input.value)} / 500`;
          feedbackEl.style.display = 'none';
        });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            sendButton.click();
          }
        });
        sendButton.addEventListener('click', async () => {
          if (sending) return;
          feedbackEl.style.display = 'none';
          const body = input.value.trim();
          if (!body) {
            feedbackEl.textContent = '请输入消息内容';
            feedbackEl.style.display = 'block';
            return;
          }
          if (safeLength(body) > 500) {
            feedbackEl.textContent = '消息最多 500 个字符';
            feedbackEl.style.display = 'block';
            return;
          }
          if (pendingSend && pendingSend.body !== body) pendingSend = null;
          if (!pendingSend) pendingSend = { body, clientMessageId: uuid() };
          sending = true;
          sendButton.disabled = true;
          sendButton.textContent = '发送中…';
          try {
            const entry = await api(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
              method: 'POST',
              body: { body: pendingSend.body, clientMessageId: pendingSend.clientMessageId },
            });
            if (!entries.some((item) => String(item.id) === String(entry.id))) entries.push(entry);
            lastEntryId = entry.id;
            pendingSend = null;
            input.value = '';
            countEl.textContent = '0 / 500';
            paintMessages();
          } catch (error) {
            feedbackEl.textContent = error.message || '发送失败，请稍后重试';
            feedbackEl.style.display = 'block';
          } finally {
            sending = false;
            sendButton.disabled = false;
            sendButton.textContent = '发送';
          }
        });
      }
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const shell = document.getElementById('chat-shell');
      if (!shell) return;
      shell.innerHTML = `<div class="chat-error-state">
        <div class="chat-error-symbol">!</div>
        <div class="chat-error-title">暂时看不到这段留言</div>
        <div class="chat-error-copy">${escapeHtml(error.message || '请稍后重试')}</div>
        <button class="primary-button" type="button" id="chat-retry">重新加载</button>
      </div>`;
      document.getElementById('chat-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

/* ---------- Reports ---------- */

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
  const targetId = (route.query.get('id') || '').trim();
  const validTarget = ['LISTING', 'USER', 'MESSAGE'].includes(targetType) && Boolean(targetId);
  setShell(`<div class="orig-ui">${wxNav('提交举报', { backHref: '#/home' })}<div class="page-shell report-shell" id="report-content"><div class="state-card"><div class="state-title">正在准备举报表单…</div></div></div></div>`);
  (async () => {
    try {
      const me = await api('/me');
      if (seq !== state.renderSeq) return;
      state.me = me;
      const box = document.getElementById('report-content');
      if (!box) return;
      if (!validTarget) {
        box.innerHTML = `<div class="report-title">提交举报</div><div class="report-subtitle">举报目标缺失或类型无效，无法提交举报。</div><div class="report-card"><div class="report-note">请从书目详情、聊天对方资料或消息位置进入举报。</div></div><button class="primary-button" type="button" id="report-go-home">返回首页</button>`;
        document.getElementById('report-go-home')?.addEventListener('click', () => navigate('/home'));
        return;
      }
      const readOnly = me.status === 'BANNED';
      let reasonCode = '';
      let idemKey = null;
      let submitted = false;
      const targetLabel = `${REPORT_TARGET_LABELS[targetType] || targetType}`;
      box.innerHTML = `
        <div class="report-title">提交举报</div>
        <div class="report-subtitle">仅用于校内违规线索反馈，举报原文仅本人与授权运营可见，不通知被举报方。</div>
        <div class="report-card">
          <div class="report-label">举报目标</div>
          <div class="report-target">${escapeHtml(targetLabel)} · ${escapeHtml(targetId)}</div>
          <div class="report-note">支持书目、用户、会话消息三类目标；不存在的目标会被服务端拒绝，不会生成举报。</div>
          <div class="report-note">举报文本按纯文本保存展示，链接不会自动打开；请勿提交与举报无关的敏感信息。</div>
        </div>
        ${readOnly ? '<div class="report-banner report-banner-error">账号已被封禁，不能提交新举报；仍可查看本人举报进度与处置申诉。</div>' : ''}
        <div class="report-banner" id="report-feedback" style="display:none"></div>
        <div class="report-card" id="report-form-card" style="${readOnly ? 'display:none' : ''}">
          <div class="report-label">举报原因（单选）</div>
          <div class="reason-grid" id="report-reason-grid">${REPORT_REASONS.map((reason) => `<div class="reason-chip" data-reason="${escapeHtml(reason.value)}" role="button" tabindex="0">${escapeHtml(reason.label)}</div>`).join('')}</div>
          <div class="report-label report-detail-label">补充说明 <span class="report-count" id="report-count">0/500</span></div>
          <textarea class="report-detail" id="report-detail" maxlength="500" placeholder="可填写时间、情形等具体说明（0–500 字），不要填写手机号等敏感信息"></textarea>
          <div class="report-field-error" id="report-field-error" style="display:none"></div>
          <div class="report-buttons">
            <button class="primary-button" id="report-submit" type="button">提交举报</button>
            <a class="secondary-button" href="#/my-reports">查看我的举报进度</a>
          </div>
        </div>
        <div class="report-card" id="report-after-card" style="${readOnly ? '' : 'display:none'}">
          <div class="report-buttons"><a class="secondary-button" href="#/my-reports">查看我的举报进度</a><a class="secondary-button" href="#/home">返回首页</a></div>
        </div>
        <div class="report-footnote">同一用户对同一目标只允许一条未决举报；重复提交不会生成第二笔，受理与扫描不代表最终处罚结论。</div>
      `;
      const feedbackEl = document.getElementById('report-feedback');
      const fieldErrorEl = document.getElementById('report-field-error');
      const detailInput = document.getElementById('report-detail');
      const countEl = document.getElementById('report-count');
      const submitButton = document.getElementById('report-submit');
      const showFeedback = (message, kind = 'error') => {
        feedbackEl.textContent = message;
        feedbackEl.className = `report-banner report-banner-${kind}`;
        feedbackEl.style.display = message ? 'block' : 'none';
      };
      const showFieldError = (message) => {
        fieldErrorEl.textContent = message;
        fieldErrorEl.style.display = message ? 'block' : 'none';
      };
      if (readOnly) return;
      detailInput.addEventListener('input', () => {
        countEl.textContent = `${safeLength(detailInput.value)}/500`;
        idemKey = null;
        showFieldError('');
      });
      box.querySelectorAll('[data-reason]').forEach((chip) => {
        const choose = () => {
          reasonCode = chip.dataset.reason;
          idemKey = null;
          showFieldError('');
          box.querySelectorAll('[data-reason]').forEach((node) => node.classList.toggle('reason-chip-active', node === chip));
        };
        chip.addEventListener('click', choose);
        chip.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            choose();
          }
        });
      });
      submitButton.addEventListener('click', async () => {
        showFeedback('');
        showFieldError('');
        if (!reasonCode) {
          showFieldError('请选择举报原因');
          return;
        }
        const detail = detailInput.value.trim();
        if (safeLength(detail) > 500) {
          showFieldError('举报说明最多 500 个字符');
          return;
        }
        if (!idemKey) idemKey = uuid();
        submitButton.disabled = true;
        submitButton.textContent = '正在提交…';
        try {
          const report = await api('/reports', {
            method: 'POST',
            body: { targetType, targetId, reasonCode, detail },
            headers: { 'Idempotency-Key': idemKey },
          });
          submitted = true;
          showFeedback(`举报已受理，受理编号：${report.id || '已生成'}。最终结果以运营处理为准。`, 'success');
          toast('举报已提交，感谢你的反馈');
          document.getElementById('report-form-card').style.display = 'none';
          document.getElementById('report-after-card').style.display = '';
        } catch (error) {
          showFeedback(error.message || '举报提交失败，请稍后重试', 'error');
          submitButton.disabled = false;
          submitButton.textContent = '提交举报';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('report-content');
      if (!box) return;
      box.innerHTML = `<div class="state-card"><div class="state-symbol">!</div><div class="state-title">举报页面加载失败</div><div class="state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button state-button" type="button" id="report-retry">重新加载</button></div>`;
      document.getElementById('report-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function scanHint(status) {
  if (status === 'FLAGGED') return '仅提示运营优先复核，不代表违规结论或处罚';
  if (status === 'PASSED') return '异步内容扫描已通过';
  return '已受理，等待异步内容扫描（不影响业务状态）';
}

function renderMyReports(seq) {
  setShell(`<div class="orig-ui">${wxNav('我的举报', { backHref: '#/profile' })}<div class="page-shell reports-shell" id="my-reports-content"><div class="reports-state"><div class="reports-state-title">正在加载举报进度…</div></div></div></div>`);
  (async () => {
    try {
      const { data, meta } = await apiEnvelope('/me/reports?limit=50');
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const total = Number(meta?.total) || items.length;
      const box = document.getElementById('my-reports-content');
      if (!box) return;
      const readOnly = state.me?.status === 'BANNED';
      box.innerHTML = `
        <div class="reports-head">
          <div><div class="reports-title">我的举报</div><div class="reports-subtitle">只展示你本人提交的举报受理与处理状态，不展示其他用户或举报原文证据。</div></div>
          ${total > 0 ? `<div class="reports-total">共 ${total} 条</div>` : ''}
        </div>
        ${readOnly ? '<div class="readonly-banner">账号已被封禁，仅可只读查看本人举报进度；不能提交新举报，仍可查看本人处置记录并申诉。</div>' : ''}
        ${
          items.length
            ? `<div class="report-list">${items
                .map(
                  (report) => `<div class="report-item">
                    <div class="report-item-top"><span class="report-status report-status-${escapeHtml(report.status)}">${escapeHtml(REPORT_STATUS_LABELS[report.status] || report.status)}</span><span class="report-scan">${escapeHtml(SCAN_STATUS_LABELS[report.scanStatus] || report.scanStatus)}</span></div>
                    <div class="report-item-target">${escapeHtml(REPORT_TARGET_LABELS[report.targetType] || report.targetType)} · ${escapeHtml(report.targetId)}</div>
                    <div class="report-item-reason">举报原因：${escapeHtml(reasonLabel(report.reasonCode))}</div>
                    <div class="report-item-detail-label">补充说明（纯文本）</div>
                    <div class="report-item-detail">${escapeHtml((report.detail || '').trim() || '未填写补充说明')}</div>
                    <div class="report-item-hint">${escapeHtml(scanHint(report.scanStatus))}。最终结果以运营处理为准，不自动处罚。</div>
                    <div class="report-item-meta">受理编号：${escapeHtml(report.id)}</div>
                    <div class="report-item-meta">提交时间：${escapeHtml(formatDateTime(report.createdAt))} · 处理时间：${escapeHtml(report.handledAt ? formatDateTime(report.handledAt) : '尚未处理')}</div>
                    <div class="report-item-resolution"><span class="resolution-label">处理结论</span>${escapeHtml((report.resolutionNote || '').trim() || '尚未填写处理结论')}</div>
                  </div>`,
                )
                .join('')}</div><div class="list-footer">已展示全部举报记录</div>`
            : `<div class="reports-state"><div class="reports-state-title">还没有提交过举报</div><div class="reports-state-copy">在书目详情、聊天对方资料或相关消息位置可以提交举报。</div><button class="primary-button" type="button" id="reports-go-home">去首页看看书</button></div>`
        }
      `;
      document.getElementById('reports-go-home')?.addEventListener('click', () => navigate('/home'));
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('my-reports-content');
      if (!box) return;
      box.innerHTML = `<div class="reports-state"><div class="reports-state-title">举报进度没有加载成功</div><div class="reports-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="reports-retry">重新加载</button></div>`;
      document.getElementById('reports-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

/* ---------- Booking & reservations ---------- */

const RESERVATION_STATUS_LABELS = {
  PENDING_CONFIRMATION: '待确认',
  CONFIRMED: '待交易',
  COMPLETED: '已完成',
  REJECTED: '已拒绝',
  CANCELLED: '已取消',
  EXPIRED: '已失效',
};
const CANCELLED_BY_LABELS = { BUYER: '买家', SELLER: '卖家', PLATFORM: '平台' };
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function reservationStatusLabel(status) {
  return RESERVATION_STATUS_LABELS[status] || status || '';
}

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

async function runReservationAction(id, action, reason = '') {
  const bodyMap = { reject: reason ? { reason } : undefined, cancel: reason ? { reason } : undefined };
  await api(`/reservations/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    ...(bodyMap[action] ? { body: bodyMap[action] } : {}),
  });
  const messages = {
    accept: '已接受预约，当前为待交易，请按约定时间地点当面交易。',
    reject: '已拒绝预约，书目已恢复在售。',
    cancel: '预约已取消，书目状态以服务端记录为准。',
    complete: '已确认完成交易，书目已标记为已售出。',
  };
  toast(messages[action] || '操作成功');
  renderRoute();
}

function promptReservationAction(id, action, status) {
  if (action === 'accept') {
    openActionModal({
      title: '接受预约',
      message: '接受后预约进入待交易，书目将标记为已预约。请按约定时间地点当面交易，确认接受吗？',
      confirmText: '接受',
      onConfirm: () => runReservationAction(id, action),
    });
  } else if (action === 'complete') {
    openActionModal({
      title: '确认完成交易',
      message: '确认后预约标记为已完成、书目变为已售出，成交数增加且不可再取消或恢复。确认完成吗？',
      confirmText: '确认完成',
      onConfirm: () => runReservationAction(id, action),
    });
  } else if (action === 'reject') {
    openActionModal({
      title: '拒绝预约',
      message: '拒绝后本次申请结束，书目恢复在售。可填写拒绝原因（0–100 字）。',
      placeholder: '可选原因，最多 100 个字符',
      showInput: true,
      inputMax: 100,
      confirmText: '拒绝',
      onConfirm: (reason) => runReservationAction(id, action, reason),
    });
  } else if (action === 'cancel') {
    openActionModal({
      title: status === 'PENDING_CONFIRMATION' ? '取消申请' : '取消预约',
      message: '取消后预约结束，书目按服务端状态恢复在售。可填写取消原因（0–100 字）。',
      placeholder: '可选原因，最多 100 个字符',
      showInput: true,
      inputMax: 100,
      confirmText: '确认取消',
      onConfirm: (reason) => runReservationAction(id, action, reason),
    });
  }
}

function renderBooking(seq, listingId) {
  if (!listingId) {
    navigate('/home');
    return;
  }
  setShell(`<div class="orig-ui">${wxNav('预约交易', { backHref: `#/detail/${encodeURIComponent(listingId)}` })}<div class="page-shell booking-shell" id="booking-content"><div class="booking-state"><div class="booking-state-title">正在获取可约时段与地点…</div><div class="booking-state-copy">只使用服务端当前生成的可约时段。</div></div></div></div>`);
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
      const view = originalCardView(listing);
      const readOnly = state.me?.status === 'BANNED';
      const isOwner = state.me?.id === listing.seller?.id;
      let unavailableNotice = '';
      if (readOnly) unavailableNotice = '账号已被封禁，无法提交预约';
      else if (isOwner) unavailableNotice = '不能预约自己发布的书目';
      else if (listing.status !== 'ON_SALE') unavailableNotice = `当前书目为「${view.statusLabel}」，暂不可预约`;
      const listingAvailable = unavailableNotice === '';
      const locations = (Array.isArray(locationsRes?.items) ? locationsRes.items : []).filter((loc) => loc.enabled === true);
      const groups = groupBookingSlots(config?.slots || []);
      if (unavailableNotice) {
        box.innerHTML = `<div class="booking-state"><div class="booking-state-symbol">!</div><div class="booking-state-title">当前暂不可预约</div><div class="booking-state-copy">${escapeHtml(unavailableNotice)}</div><button class="primary-button" type="button" id="booking-back">返回详情</button></div>`;
        document.getElementById('booking-back')?.addEventListener('click', () => navigate(`/detail/${encodeURIComponent(listingId)}`));
        return;
      }
      if (!groups.length || !locations.length) {
        box.innerHTML = `<div class="booking-card listing-summary"><div class="summary-title">${escapeHtml(listing.title)}</div><div class="summary-meta"><span class="summary-price">${view.priceText}</span><span class="summary-status">${escapeHtml(view.statusLabel)}</span></div></div>
          <div class="booking-state"><div class="booking-state-symbol soft">空</div><div class="booking-state-title">${!groups.length ? '当前暂无可约时段' : '当前暂无可预约地点'}</div><div class="booking-state-copy">${!groups.length ? '可能是今日可约时间已结束或运营调整。可稍后刷新，不会为你自行生成时段。' : '运营尚未配置启用地点，请稍后刷新。'}</div><button class="secondary-button" type="button" id="booking-refresh">刷新可约时段</button></div>`;
        document.getElementById('booking-refresh')?.addEventListener('click', () => renderRoute());
        return;
      }
      let selectedDate = groups[0].dateKey;
      let selectedSlotStart = '';
      let selectedLocationId = locations[0].id;
      let idemKey = null;
      box.innerHTML = `
        <div class="booking-card listing-summary">
          <div class="summary-title">${escapeHtml(listing.title)}</div>
          <div class="summary-meta"><span class="summary-price">${view.priceText}</span><span class="summary-status">${escapeHtml(view.statusLabel)}</span></div>
          ${!listingAvailable ? `<div class="unavailable-note">${escapeHtml(unavailableNotice)}</div>` : ''}
        </div>
        <div class="booking-card rules-card">
          <div class="rules-title">可约规则</div>
          <div class="rules-copy">可预约未来 ${Number(config.bookingDays) || groups.length} 天内的时段，每个时段 ${Number(config.slotMinutes) || '—'} 分钟，每天 ${escapeHtml(config.dayStart || '')}–${escapeHtml(config.dayEnd || '')}（${escapeHtml(config.timezone || 'Asia/Shanghai')}）。</div>
          <div class="rules-copy">时段为服务端只读候选，不是锁位；最终以提交时服务端校验为准。</div>
        </div>
        <div class="booking-banner booking-banner-error" id="booking-feedback" style="display:none"></div>
        <div class="booking-card">
          <div class="field-head"><div class="field-label">预约时段</div><div class="field-required">必选 · 仅提交服务端 slotStart</div></div>
          <div class="date-scroll"><div class="date-row" id="booking-dates">${groups.map((group) => `<div class="date-chip ${group.dateKey === selectedDate ? 'date-chip-active' : ''}" data-date="${escapeHtml(group.dateKey)}" role="button" tabindex="0"><div class="date-chip-day">${escapeHtml(group.dateLabel)}</div><div class="date-chip-week">${escapeHtml(group.weekdayLabel)}</div></div>`).join('')}</div></div>
          <div class="slot-grid" id="booking-slots"></div>
          <div class="selected-summary" id="booking-slot-summary"></div>
          <div class="field-error" id="booking-slot-error" style="display:none"></div>
        </div>
        <div class="booking-card">
          <div class="field-head"><div class="field-label">交易地点</div><div class="field-required">必选 · 仅展示启用地点</div></div>
          <div class="location-list" id="booking-locations">${locations.map((loc) => `<div class="location-chip ${loc.id === selectedLocationId ? 'location-chip-active' : ''}" data-location="${escapeHtml(loc.id)}" role="button" tabindex="0">${escapeHtml(loc.name)}</div>`).join('')}</div>
          <div class="selected-summary" id="booking-location-summary">已选地点：${escapeHtml(locations[0].name)}</div>
        </div>
        <div class="booking-card">
          <div class="field-head"><div class="field-label">备注</div><div class="field-required">可选 · 0–100 字 · <span id="booking-note-count">0</span>/100</div></div>
          <textarea class="note-input" id="booking-note" maxlength="100" placeholder="例如：请带上上册（请勿填写手机号等敏感信息）"></textarea>
          <div class="field-error" id="booking-note-error" style="display:none"></div>
        </div>
        <div class="safety-note booking-safety">请在校内公共地点当面验书；确认书况无误后再付款。平台不收取任何费用，请勿提前转账或支付定金。</div>
        <button class="primary-button booking-submit" id="booking-submit" type="button">提交预约</button>
        <div class="booking-footnote">提交后会生成待卖家确认的预约、真实预约卡片与唯一会话；请勿重复点击。</div>
      `;
      const feedbackEl = document.getElementById('booking-feedback');
      const slotError = document.getElementById('booking-slot-error');
      const showFeedback = (message, kind = 'error') => {
        feedbackEl.textContent = message;
        feedbackEl.className = `booking-banner booking-banner-${kind}`;
        feedbackEl.style.display = message ? 'block' : 'none';
      };
      const renderSlots = () => {
        const group = groups.find((g) => g.dateKey === selectedDate) || groups[0];
        const slotsBox = document.getElementById('booking-slots');
        slotsBox.innerHTML = group
          ? group.slots.map((slot) => `<div class="slot-chip ${slot.start === selectedSlotStart ? 'slot-chip-active' : ''}" data-slot="${escapeHtml(slot.start)}" role="button" tabindex="0">${escapeHtml(slot.rangeText)}</div>`).join('')
          : '<div class="empty-inline">当前没有可展示的时段</div>';
        slotsBox.querySelectorAll('[data-slot]').forEach((node) => {
          const choose = () => {
            selectedSlotStart = node.dataset.slot;
            idemKey = null;
            slotError.style.display = 'none';
            renderSlots();
          };
          node.addEventListener('click', choose);
          node.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              choose();
            }
          });
        });
        const chosen = group?.slots.find((slot) => slot.start === selectedSlotStart);
        document.getElementById('booking-slot-summary').textContent = chosen ? `已选时段：${group.dateKey} ${chosen.rangeText}` : '';
      };
      renderSlots();
      box.querySelectorAll('[data-date]').forEach((node) => {
        const choose = () => {
          if (selectedDate === node.dataset.date) return;
          selectedDate = node.dataset.date;
          selectedSlotStart = '';
          idemKey = null;
          box.querySelectorAll('[data-date]').forEach((n) => n.classList.toggle('date-chip-active', n === node));
          renderSlots();
        };
        node.addEventListener('click', choose);
        node.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            choose();
          }
        });
      });
      box.querySelectorAll('[data-location]').forEach((node) => {
        const choose = () => {
          selectedLocationId = node.dataset.location;
          idemKey = null;
          box.querySelectorAll('[data-location]').forEach((n) => n.classList.toggle('location-chip-active', n === node));
          const loc = locations.find((item) => item.id === selectedLocationId);
          document.getElementById('booking-location-summary').textContent = `已选地点：${loc?.name || ''}`;
        };
        node.addEventListener('click', choose);
        node.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            choose();
          }
        });
      });
      const noteInput = document.getElementById('booking-note');
      noteInput.addEventListener('input', () => {
        document.getElementById('booking-note-count').textContent = String(safeLength(noteInput.value));
        idemKey = null;
      });
      const submitButton = document.getElementById('booking-submit');
      submitButton.addEventListener('click', async () => {
        showFeedback('');
        slotError.style.display = 'none';
        if (!selectedSlotStart) {
          slotError.textContent = '请选择预约时段';
          slotError.style.display = 'block';
          return;
        }
        if (!selectedLocationId) {
          showFeedback('请选择交易地点');
          return;
        }
        const note = noteInput.value.trim();
        if (safeLength(note) > 100) {
          showFeedback('备注最多 100 个字符');
          return;
        }
        if (!idemKey) idemKey = uuid();
        submitButton.disabled = true;
        submitButton.textContent = '正在提交…';
        try {
          const result = await api(`/listings/${encodeURIComponent(listingId)}/reservations`, {
            method: 'POST',
            headers: { 'Idempotency-Key': idemKey },
            body: { slotStart: selectedSlotStart, locationId: selectedLocationId, ...(note ? { note } : {}) },
          });
          toast('预约已提交，等待卖家确认');
          if (seq === state.renderSeq) navigate(`/reservation/${encodeURIComponent(result.reservation?.id || result.reservationId || '')}`);
        } catch (error) {
          showFeedback(error.message || '预约提交失败，请稍后重试');
          submitButton.disabled = false;
          submitButton.textContent = '提交预约';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('booking-content');
      if (!box) return;
      box.innerHTML = `<div class="booking-state"><div class="booking-state-symbol">!</div><div class="booking-state-title">预约信息没有加载成功</div><div class="booking-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="booking-retry">重新加载</button></div>`;
      document.getElementById('booking-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function reservationActionsHtml(item, role = '') {
  const actions = item.actions || {};
  const status = item.status || '';
  const buttons = [];
  if (actions.canAccept) buttons.push(`<div class="mini-button mini-button-primary" data-res-action="accept" data-res-id="${escapeHtml(item.id)}" role="button" tabindex="0">接受预约</div>`);
  if (actions.canReject) buttons.push(`<div class="mini-button mini-button-danger" data-res-action="reject" data-res-id="${escapeHtml(item.id)}" role="button" tabindex="0">拒绝</div>`);
  if (actions.canComplete) buttons.push(`<div class="mini-button mini-button-primary" data-res-action="complete" data-res-id="${escapeHtml(item.id)}" role="button" tabindex="0">确认完成</div>`);
  if (actions.canCancel) buttons.push(`<div class="mini-button mini-button-danger" data-res-action="cancel" data-res-id="${escapeHtml(item.id)}" role="button" tabindex="0">${status === 'PENDING_CONFIRMATION' ? '取消申请' : '取消预约'}</div>`);
  if (item.canEnterConversation && item.conversationId) buttons.push(`<a class="mini-button mini-button-plain" href="#/chat/${encodeURIComponent(item.conversationId)}">进入会话</a>`);
  return buttons.join('');
}

function reservationStatusHint(item, role) {
  const status = item.status || '';
  if (status === 'PENDING_CONFIRMATION') return role === 'seller' ? '待你处理：接受或拒绝买家的预约申请。' : '等待卖家确认，确认截止前卖家可接受或拒绝。';
  if (status === 'CONFIRMED') return '已接受预约，请按约定时间地点当面交易，完成后由卖家确认完成。';
  if (status === 'COMPLETED') return '交易已完成。';
  if (status === 'REJECTED') return '卖家已拒绝预约，书目已恢复在售。';
  if (status === 'CANCELLED') return '预约已取消，状态以服务端记录为准。';
  return '预约已失效。';
}

function renderReservations(seq, route) {
  const role = route.query.get('role') === 'seller' ? 'seller' : 'buyer';
  setShell(`<div class="orig-ui">${wxNav('预约', { backHref: '#/profile' })}<div class="page-shell reservations-shell" id="reservations-content"><div class="reservations-state"><div class="reservations-state-symbol soft">约</div><div class="reservations-state-title">正在整理预约记录…</div><div class="reservations-state-copy">加载中，请稍候。</div></div></div></div>`);
  (async () => {
    try {
      const { data, meta } = await apiEnvelope(`/me/reservations?role=${role}&limit=50`);
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const pendingCount = Number(meta?.pendingCount) || 0;
      const box = document.getElementById('reservations-content');
      if (!box) return;
      const cards = items
        .map((item) => {
          const roleLabel = role === 'buyer' ? '卖家' : '买家';
          const rawCover = item.listing?.coverImageKey;
          const cover = imageUrlFor(rawCover) || resolveBookCover(item.listing?.title, item.listing?.category);
          const isPending = item.status === 'PENDING_CONFIRMATION';
          const reasonText = item.cancelReason || item.rejectReason || '';
          const reasonLabelText = item.cancelReason ? '取消原因' : '拒绝原因';
          return `<div class="reservation-card ${isPending ? 'reservation-card-pending' : ''}" data-res-card="${escapeHtml(item.id)}">
            <div class="reservation-top">
              <div class="status-group"><span class="reservation-status status-${escapeHtml(item.status || '')}">${escapeHtml(reservationStatusLabel(item.status))}</span>${isPending && role === 'seller' ? '<span class="pending-chip">待你处理</span>' : ''}${item.isOverdue ? '<span class="overdue-chip">已逾期</span>' : ''}</div>
              <a class="reservation-arrow" href="#/reservation/${encodeURIComponent(item.id)}">查看详情 ›</a>
            </div>
            ${item.isOverdue ? '<div class="overdue-alert">该预约已超过卖家确认截止时间，仍可继续处理或取消。</div>' : ''}
            <div class="reservation-listing">
              <img class="reservation-cover" src="${escapeHtml(cover)}" alt="" />
              <div class="reservation-listing-main">
                <div class="reservation-book-title">${escapeHtml(item.listing?.title || '关联书目')}</div>
                <div class="reservation-book-meta"><span class="reservation-price">${formatPrice(item.listing?.priceCents ?? 0)}</span><span class="reservation-book-status">${escapeHtml(originalStatus(item.listing?.status || ''))}</span></div>
              </div>
              <a class="link-button" href="#/detail/${encodeURIComponent(item.listingId || item.listing?.id || '')}">书目</a>
            </div>
            <div class="counterpart-row"><img class="counterpart-avatar" src="${escapeHtml(originalAvatarUrl(item.counterpart?.avatarKey))}" alt="" /><span class="counterpart-label">${roleLabel}</span><span class="counterpart-name">${escapeHtml(item.counterpart?.nickname || '同学')}</span></div>
            <div class="reservation-info-grid">
              <div class="info-line"><span class="info-label">预约时段</span><span class="info-value info-strong">${escapeHtml(formatSlotRange(item.slotStart, item.slotEnd))}</span></div>
              <div class="info-line"><span class="info-label">交易地点</span><span class="info-value">${escapeHtml(item.locationNameSnapshot || '')}</span></div>
              <div class="info-line"><span class="info-label">备注</span><span class="info-value">${escapeHtml(item.note?.trim() || '未填写')}</span></div>
              ${isPending ? `<div class="info-line"><span class="info-label">确认截止</span><span class="info-value">${escapeHtml(formatDateTime(item.confirmationDeadline))}</span></div>` : ''}
              ${reasonText ? `<div class="info-line"><span class="info-label">${reasonLabelText}</span><span class="info-value info-reason">${escapeHtml(reasonText)}</span></div>` : ''}
              <div class="info-line"><span class="info-label">状态更新</span><span class="info-value">${escapeHtml(formatDateTime(item.updatedAt))}</span></div>
            </div>
            <div class="status-hint">${escapeHtml(reservationStatusHint(item, role))}</div>
            ${reservationActionsHtml(item, role) ? `<div class="reservation-actions">${reservationActionsHtml(item, role)}</div>` : ''}
          </div>`;
        })
        .join('');
      box.innerHTML = `
        <div class="reservations-head"><div class="reservations-title">我的预约</div><div class="reservations-subtitle">以服务端状态为准 · 线下当面验书交易</div></div>
        <div class="role-tabs">
          <a class="role-tab ${role === 'buyer' ? 'role-tab-active' : ''}" href="#/reservations?role=buyer">我发起的</a>
          <a class="role-tab ${role === 'seller' ? 'role-tab-active' : ''}" href="#/reservations?role=seller"><span>我收到的</span>${pendingCount > 0 ? `<span class="role-count">${pendingCount}</span>` : ''}</a>
        </div>
        ${role === 'seller' ? `<div class="pending-summary">${pendingCount > 0 ? `待处理 ${pendingCount} 条 · 待确认申请已置顶，请及时接受或拒绝。` : '当前没有待处理的预约申请。'}</div>` : ''}
        ${state.me?.status === 'BANNED' ? '<div class="readonly-banner">账号已被封禁，仅可只读查看预约记录，不能接受、拒绝、取消或完成预约。</div>' : ''}
        ${
          items.length
            ? `<div class="reservation-list">${cards}</div><div class="list-footer">已展示全部预约记录</div>`
            : `<div class="reservations-state"><div class="reservations-state-symbol soft">约</div><div class="reservations-state-title">${role === 'buyer' ? '还没有发起预约' : '还没有收到预约申请'}</div><div class="reservations-state-copy">${role === 'buyer' ? '在在售书目详情点击“预约交易”，选择服务端可约时段和校内地点即可发起。' : '当买家预约你的在售书目时，待确认申请会置顶显示在这里。'}</div></div>`
        }
      `;
      box.querySelectorAll('[data-res-action]').forEach((node) => {
        const run = () => {
          const id = node.dataset.resId;
          const action = node.dataset.resAction;
          const card = node.closest('[data-res-card]');
          const status = card?.querySelector('.reservation-status')?.textContent || '';
          promptReservationAction(id, action, status === '待确认' ? 'PENDING_CONFIRMATION' : status === '待交易' ? 'CONFIRMED' : status);
        };
        node.addEventListener('click', run);
        node.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            run();
          }
        });
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('reservations-content');
      if (!box) return;
      box.innerHTML = `<div class="reservations-state"><div class="reservations-state-symbol">!</div><div class="reservations-state-title">预约记录没有加载成功</div><div class="reservations-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="reservations-retry">重新加载</button></div>`;
      document.getElementById('reservations-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function renderReservationDetail(seq, id) {
  if (!id) {
    navigate('/reservations');
    return;
  }
  setShell(`<div class="orig-ui">${wxNav('预约详情', { backHref: '#/reservations' })}<div class="page-shell rd-shell" id="reservation-content"><div class="rd-state"><div class="rd-state-title">正在加载预约详情…</div></div></div></div>`);
  (async () => {
    try {
      const item = await api(`/reservations/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('reservation-content');
      if (!box) return;
      const status = item.status || '';
      const isPending = status === 'PENDING_CONFIRMATION';
      const actions = item.actions || {};
      const rawCover = item.listing?.coverImageKey;
      const cover = imageUrlFor(rawCover) || resolveBookCover(item.listing?.title, item.listing?.category);
      const reasonText = item.cancelReason || item.rejectReason || '';
      const reasonLabelText = item.cancelReason ? '取消原因' : item.rejectReason ? '拒绝原因' : '';
      const hasAction = actions.canAccept || actions.canReject || actions.canCancel || actions.canComplete || item.canEnterConversation;
      const actionButtons = [];
      if (actions.canAccept && state.me?.status !== 'BANNED') actionButtons.push('<div class="rd-action rd-action-primary" data-rd-action="accept" role="button" tabindex="0">接受预约</div>');
      if (actions.canReject && state.me?.status !== 'BANNED') actionButtons.push('<div class="rd-action rd-action-danger" data-rd-action="reject" role="button" tabindex="0">拒绝预约</div>');
      if (actions.canComplete && state.me?.status !== 'BANNED') actionButtons.push('<div class="rd-action rd-action-primary" data-rd-action="complete" role="button" tabindex="0">确认完成交易</div>');
      if (actions.canCancel && state.me?.status !== 'BANNED') actionButtons.push(`<div class="rd-action rd-action-danger" data-rd-action="cancel" role="button" tabindex="0">${isPending ? '取消申请' : '取消预约'}</div>`);
      if (item.canEnterConversation && item.conversationId) actionButtons.push(`<a class="rd-action rd-action-plain" href="#/chat/${encodeURIComponent(item.conversationId)}">进入会话</a>`);
      box.innerHTML = `
        <div class="rd-head"><div class="rd-title">预约详情</div><a class="rd-link" href="#/reservations">全部预约 ›</a></div>
        ${state.me?.status === 'BANNED' ? '<div class="rd-banner rd-banner-error">账号已被封禁，仅可查看预约记录，不能执行预约操作。</div>' : ''}
        ${item.isOverdue ? '<div class="rd-banner rd-banner-overdue">该预约已超过卖家确认截止时间，待交易预约不会自动回售或失效。</div>' : ''}
        <div class="rd-card rd-status-card">
          <div class="rd-status-row"><span class="rd-status status-${escapeHtml(status)}">${escapeHtml(reservationStatusLabel(status))}</span>${isPending ? '<span class="rd-pending">待卖家处理</span>' : ''}</div>
          <div class="rd-hint">${escapeHtml(reservationStatusHint(item, ''))}</div>
          ${item.isOverdue ? '<div class="rd-tip">待交易预约不会自动回售或失效，只有卖家确认完成或买卖任一方取消才改变状态。</div>' : ''}
        </div>
        <div class="rd-card">
          <div class="rd-listing">
            <img class="rd-cover" src="${escapeHtml(cover)}" alt="" />
            <div class="rd-listing-main"><div class="rd-book-title">${escapeHtml(item.listing?.title || '关联书目')}</div><div class="rd-book-meta"><span class="rd-price">${formatPrice(item.listing?.priceCents ?? 0)}</span><span class="rd-book-status">${escapeHtml(originalStatus(item.listing?.status || ''))}</span></div></div>
            <a class="rd-link" href="#/detail/${encodeURIComponent(item.listing?.id || item.listingId || '')}">查看书目</a>
          </div>
          <div class="rd-counterpart"><img class="rd-avatar" src="${escapeHtml(originalAvatarUrl(item.counterpart?.avatarKey))}" alt="" /><span>对方：${escapeHtml(item.counterpart?.nickname || '同学')}</span></div>
        </div>
        <div class="rd-card">
          <div class="rd-row"><span class="rd-label">预约时段</span><span class="rd-value rd-strong">${escapeHtml(formatSlotRange(item.slotStart, item.slotEnd))}</span></div>
          <div class="rd-row"><span class="rd-label">交易地点</span><span class="rd-value">${escapeHtml(item.locationNameSnapshot || '')}</span></div>
          <div class="rd-row"><span class="rd-label">备注</span><span class="rd-value">${escapeHtml(item.note?.trim() || '未填写')}</span></div>
          <div class="rd-row"><span class="rd-label">提交时间</span><span class="rd-value">${escapeHtml(formatDateTime(item.createdAt))}</span></div>
          ${isPending ? `<div class="rd-row"><span class="rd-label">确认截止</span><span class="rd-value">${escapeHtml(formatDateTime(item.confirmationDeadline))}</span></div>` : ''}
          <div class="rd-row"><span class="rd-label">状态更新</span><span class="rd-value">${escapeHtml(formatDateTime(item.updatedAt))}</span></div>
        </div>
        ${
          reasonText || status === 'COMPLETED' || status === 'CANCELLED'
            ? `<div class="rd-card"><div class="rd-section-title">处理记录</div>
                ${item.respondedAt ? `<div class="rd-row"><span class="rd-label">卖家处理</span><span class="rd-value">${escapeHtml(formatDateTime(item.respondedAt))}</span></div>` : ''}
                ${reasonText ? `<div class="rd-row"><span class="rd-label">${reasonLabelText}</span><span class="rd-value rd-reason">${escapeHtml(reasonText)}</span></div>` : ''}
                ${item.completedAt ? `<div class="rd-row"><span class="rd-label">完成时间</span><span class="rd-value">${escapeHtml(formatDateTime(item.completedAt))}</span></div>` : ''}
                ${item.cancelledAt ? `<div class="rd-row"><span class="rd-label">取消方 / 时间</span><span class="rd-value">${escapeHtml(CANCELLED_BY_LABELS[item.cancelledBy] || item.cancelledBy || '')} · ${escapeHtml(formatDateTime(item.cancelledAt))}</span></div>` : ''}
              </div>`
            : ''
        }
        <div class="rd-card rd-actions-card">
          <div class="rd-section-title">可执行操作</div>
          ${actionButtons.length ? `<div class="rd-actions">${actionButtons.join('')}</div>` : '<div class="rd-no-action">当前服务端未授予可执行操作，仅可回看记录。</div>'}
        </div>
        <div class="rd-safety">请在校内公共地点当面验书；确认书况无误后再付款。平台不收取任何费用，请勿提前转账或支付定金。</div>
      `;
      box.querySelectorAll('[data-rd-action]').forEach((node) => {
        const run = () => promptReservationAction(id, node.dataset.rdAction, status);
        node.addEventListener('click', run);
        node.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            run();
          }
        });
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('reservation-content');
      if (!box) return;
      box.innerHTML = `<div class="rd-head"><div class="rd-title">预约详情</div><a class="rd-link" href="#/reservations">全部预约 ›</a></div><div class="rd-state"><div class="rd-state-symbol">!</div><div class="rd-state-title">预约详情没有加载成功</div><div class="rd-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="rd-retry">重新加载</button><button class="secondary-button" type="button" id="rd-back">返回我的预约</button></div>`;
      document.getElementById('rd-retry')?.addEventListener('click', () => renderRoute());
      document.getElementById('rd-back')?.addEventListener('click', () => navigate('/reservations'));
    }
  })();
}

/* ---------- Enforcement & appeals ---------- */

function appealIsPending(appeal) {
  return Boolean(appeal && (appeal.status === 'SUBMITTED' || appeal.status === 'UNDER_REVIEW'));
}

function enforcementCanAppeal(item) {
  return item.status === 'ACTIVE' && !appealIsPending(item.latestAppeal);
}

function originalAppealFields(appeal) {
  const statusLabelText = APPEAL_STATUS_LABELS[appeal.status] || appeal.status;
  const scanLabel = SCAN_STATUS_LABELS[appeal.scanStatus] || appeal.scanStatus;
  const scanHintText = scanHint(appeal.scanStatus);
  return {
    statusLabel: statusLabelText,
    scanLabel,
    scanHint: scanHintText,
    decisionNote: (appeal.decisionNote || '').trim() || '尚未复核',
    resultingStatusLabel: appeal.resultingStatus ? RESTORATION_LABELS[appeal.resultingStatus] || appeal.resultingStatus : '—',
    createdText: formatDateTime(appeal.createdAt),
    decidedText: appeal.decidedAt ? formatDateTime(appeal.decidedAt) : '尚未复核',
  };
}

function originalAppealCardHtml(appeal) {
  if (!appeal) return '<div class="enforce-empty-soft">尚未提交申诉。</div>';
  const a = originalAppealFields(appeal);
  const refs = Array.isArray(appeal.evidenceRefs) ? appeal.evidenceRefs : [];
  return `
    <div class="enforce-kv"><span class="enforce-k">申诉状态</span><span class="enforce-appeal-status">${escapeHtml(a.statusLabel)}</span></div>
    <div class="enforce-kv"><span class="enforce-k">受理编号</span><span class="enforce-break">${escapeHtml(appeal.id)}</span></div>
    <div class="enforce-kv"><span class="enforce-k">提交时间</span><span>${escapeHtml(a.createdText)}</span></div>
    <div class="enforce-kv"><span class="enforce-k">内容扫描标记</span><span>${escapeHtml(a.scanLabel)}（${escapeHtml(a.scanHint)}）</span></div>
    <div class="enforce-kv"><span class="enforce-k">申诉说明</span><span class="enforce-v">${escapeHtml(appeal.statement)}</span></div>
    ${refs.length ? `<div class="enforce-kv"><span class="enforce-k">申诉文本引用</span><div class="enforce-evidence">${refs.map((ref) => `<div>${escapeHtml(ref)}</div>`).join('')}</div></div>` : ''}
    <div class="enforce-kv"><span class="enforce-k">复核状态 / 说明</span><span class="enforce-v">${escapeHtml(a.decidedText)} · ${escapeHtml(a.decisionNote)}</span></div>
    ${appeal.resultingStatus ? `<div class="enforce-kv"><span class="enforce-k">恢复结果</span><span>${escapeHtml(a.resultingStatusLabel)}</span></div>` : ''}
  `;
}

function renderEnforcement(seq, route) {
  const id = route.params[0] ? decodeURIComponent(route.params[0]) : '';
  if (id) {
    renderEnforcementDetail(seq, id);
    return;
  }
  setShell(`<div class="orig-ui">${wxNav('处置记录与申诉', { backHref: '#/profile' })}<div class="page-shell enforce-shell" id="enforcement-content"><div class="enforce-state"><div class="enforce-state-title">正在加载处置记录…</div></div></div></div>`);
  (async () => {
    try {
      const data = await api('/me/enforcement-cases?limit=50');
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const box = document.getElementById('enforcement-content');
      if (!box) return;
      const banned = state.me?.status === 'BANNED';
      box.innerHTML = `
        <div class="enforce-head">
          <div><div class="enforce-title">处置记录与申诉</div><div class="enforce-subtitle">处置记录只读展示；申诉期间处置继续生效，不恢复展示，结果只以运营人工复核为准。</div></div>
        </div>
        ${banned ? '<div class="enforce-banner enforce-banner-warn">账号已被封禁：仍可只读查看本人处置记录并提交本人申诉；是否解封由运营人工决定，申诉不自动解封或恢复书目。</div>' : ''}
        ${
          items.length
            ? `<div class="enforce-list">${items
                .map((item) => {
                  const appeal = item.latestAppeal;
                  return `<a class="enforce-list-item" href="#/enforcement/${encodeURIComponent(item.id)}">
                    <div class="enforce-card-top"><span class="enforce-case-type">${escapeHtml(CASE_TYPE_LABELS[item.caseType] || item.caseType)}</span><span class="enforce-case-status">${escapeHtml(CASE_STATUS_LABELS[item.status] || item.status)}</span></div>
                    <div class="enforce-book-title">${escapeHtml(item.listing?.title || '关联书目')}</div>
                    <div class="enforce-book-meta">${escapeHtml(formatDateTime(item.createdAt))} · 处置原因：${escapeHtml(reasonLabel(item.reasonCode))}</div>
                    <div class="enforce-reason-preview">${escapeHtml(item.reasonDetail || '')}</div>
                    <div class="enforce-list-foot"><span>${appeal ? `最新申诉：${escapeHtml(APPEAL_STATUS_LABELS[appeal.status] || appeal.status)}` : '尚未申诉'}</span><span class="enforce-more">查看记录与申诉 ›</span></div>
                  </a>`;
                })
                .join('')}</div><div class="list-footer">已展示全部处置记录</div>`
            : `<div class="enforce-state"><div class="enforce-state-title">暂无处置记录</div><div class="enforce-state-copy">若书目被强制下架或永久移除，记录会长期保留在此并可提交申诉。</div></div>`
        }
      `;
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('enforcement-content');
      if (!box) return;
      box.innerHTML = `<div class="enforce-state"><div class="enforce-state-title">处置记录没有加载成功</div><div class="enforce-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="enforce-retry">重新加载</button></div>`;
      document.getElementById('enforce-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

function renderEnforcementDetail(seq, id) {
  setShell(`<div class="orig-ui">${wxNav('处置记录与申诉', { backHref: '#/enforcement' })}<div class="page-shell enforce-shell" id="enforcement-detail-content"><div class="enforce-state"><div class="enforce-state-title">正在加载处置记录…</div></div></div></div>`);
  (async () => {
    try {
      const item = await api(`/me/enforcement-cases/${encodeURIComponent(id)}`);
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('enforcement-detail-content');
      if (!box) return;
      const banned = state.me?.status === 'BANNED';
      const canAppeal = enforcementCanAppeal(item);
      const blocked = !canAppeal
        ? item.status !== 'ACTIVE'
          ? '处置已撤销，无需再次申诉'
          : '已有未决申诉，请等待运营人工复核，不会重复创建'
        : '';
      const refs = Array.isArray(item.evidenceRefs) ? item.evidenceRefs : [];
      box.innerHTML = `
        <div class="enforce-head"><div><div class="enforce-title">处置与申诉详情</div><div class="enforce-subtitle">处置记录只读展示；申诉期间处置继续生效，不恢复展示，结果只以运营人工复核为准。</div></div></div>
        ${banned ? '<div class="enforce-banner enforce-banner-warn">账号已被封禁：仍可只读查看本人处置记录并提交本人申诉；是否解封由运营人工决定，申诉不自动解封或恢复书目。</div>' : ''}
        <div class="enforce-banner enforce-banner-error" id="enforce-feedback" style="display:none"></div>
        <div class="enforce-card">
          <div class="enforce-card-top"><span class="enforce-case-type">${escapeHtml(CASE_TYPE_LABELS[item.caseType] || item.caseType)}</span><span class="enforce-case-status">${escapeHtml(CASE_STATUS_LABELS[item.status] || item.status)}</span></div>
          <div class="enforce-book-title">${escapeHtml(item.listing?.title || '关联书目')}</div>
          <div class="enforce-book-meta">${formatPrice(item.listing?.priceCents ?? 0)} · 书目当前状态：${escapeHtml(originalStatus(item.listing?.status || 'REMOVED'))}</div>
          <div class="enforce-kv"><span class="enforce-k">处置原因类别</span><span>${escapeHtml(reasonLabel(item.reasonCode))}</span></div>
          <div class="enforce-kv"><span class="enforce-k">具体原因</span><span class="enforce-v">${escapeHtml(item.reasonDetail || '')}</span></div>
          <div class="enforce-kv"><span class="enforce-k">规则依据</span><span class="enforce-v">${escapeHtml(item.ruleBasis || '')}</span></div>
          <div class="enforce-kv"><span class="enforce-k">处置时间</span><span>${escapeHtml(formatDateTime(item.createdAt))}</span></div>
          ${refs.length ? `<div class="enforce-kv"><span class="enforce-k">证据文本引用</span><div class="enforce-evidence">${refs.map((ref) => `<div>${escapeHtml(ref)}</div>`).join('')}</div></div>` : ''}
          ${item.status === 'REVOKED' ? `<div class="enforce-kv"><span class="enforce-k">撤销时间 / 恢复结果</span><span>${escapeHtml(formatDateTime(item.revokedAt))} · ${escapeHtml(RESTORATION_LABELS[item.restorationStatus] || '—')}</span></div>` : ''}
          <div class="enforce-note">证据仅支持只读文本引用，不上传附件；链接与标记按纯文本显示，不自动打开。卖家不能自行编辑、重新上架或删除被处置书目。</div>
        </div>
        <div class="enforce-card"><div class="enforce-section">最新申诉</div>${originalAppealCardHtml(item.latestAppeal)}</div>
        <div class="enforce-card">
          <div class="enforce-section">提交申诉</div>
          ${
            canAppeal
              ? `<div class="enforce-note">说明需为 1–2000 字，提交即先受理；内容安全异步扫描不阻塞受理，FLAGGED 只提示运营优先复核、不自动处罚或恢复。同一处置单存在未决申诉时不能重复提交。</div>
                 <div class="enforce-label">申诉说明 <span class="enforce-count" id="appeal-count">0/2000</span></div>
                 <textarea class="enforce-textarea" id="appeal-statement" maxlength="2000" placeholder="请具体说明申诉理由与事实（纯文本）"></textarea>
                 <div class="enforce-field-error" id="appeal-statement-error" style="display:none"></div>
                 <div class="enforce-label">文本证据引用（可选，每行一条，最多 10 条，每条最多 500 字）</div>
                 <textarea class="enforce-textarea enforce-textarea-small" id="appeal-evidence" maxlength="5000" placeholder="例如：聊天记录截图编号或书目版本信息；不上传附件"></textarea>
                 <div class="enforce-field-error" id="appeal-evidence-error" style="display:none"></div>
                 <div class="enforce-note">仅支持文本引用，不上传附件，不自动打开链接。</div>
                 <button class="primary-button enforce-submit" id="appeal-submit" type="button">提交申诉（处置继续生效）</button>`
              : `<div class="enforce-empty-soft">${escapeHtml(blocked || '当前不可提交申诉')}</div>`
          }
        </div>
      `;
      if (!canAppeal) return;
      const statementInput = document.getElementById('appeal-statement');
      const evidenceInput = document.getElementById('appeal-evidence');
      const countEl = document.getElementById('appeal-count');
      const feedbackEl = document.getElementById('enforce-feedback');
      const statementError = document.getElementById('appeal-statement-error');
      const evidenceError = document.getElementById('appeal-evidence-error');
      const submitButton = document.getElementById('appeal-submit');
      statementInput.addEventListener('input', () => {
        countEl.textContent = `${safeLength(statementInput.value)}/2000`;
      });
      submitButton.addEventListener('click', async () => {
        feedbackEl.style.display = 'none';
        statementError.style.display = 'none';
        evidenceError.style.display = 'none';
        const statement = statementInput.value.trim();
        const len = safeLength(statement);
        if (len < 1 || len > 2000) {
          statementError.textContent = '申诉说明需为 1–2000 个字符';
          statementError.style.display = 'block';
          return;
        }
        const refsInput = evidenceInput.value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (refsInput.length > 10 || refsInput.some((item) => safeLength(item) > 500)) {
          evidenceError.textContent = '文本引用最多 10 条，每条最多 500 字';
          evidenceError.style.display = 'block';
          return;
        }
        submitButton.disabled = true;
        submitButton.textContent = '正在提交…';
        try {
          await api(`/enforcement-cases/${encodeURIComponent(id)}/appeals`, {
            method: 'POST',
            body: { statement, ...(refsInput.length ? { evidenceRefs: refsInput } : {}) },
          });
          toast('申诉已提交，等待运营人工复核');
          if (seq === state.renderSeq) renderRoute();
        } catch (error) {
          feedbackEl.textContent = error.message || '申诉提交失败，请稍后重试';
          feedbackEl.className = 'enforce-banner enforce-banner-error';
          feedbackEl.style.display = 'block';
          submitButton.disabled = false;
          submitButton.textContent = '提交申诉（处置继续生效）';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('enforcement-detail-content');
      if (!box) return;
      box.innerHTML = `<div class="enforce-state"><div class="enforce-state-title">处置记录没有加载成功</div><div class="enforce-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="enforce-back">返回列表</button></div>`;
      document.getElementById('enforce-back')?.addEventListener('click', () => navigate('/enforcement'));
    }
  })();
}

function renderMyAppeals(seq) {
  setShell(`<div class="orig-ui">${wxNav('我的申诉', { backHref: '#/enforcement' })}<div class="page-shell enforce-shell" id="my-appeals-content"><div class="enforce-state"><div class="enforce-state-title">正在加载申诉记录…</div></div></div></div>`);
  (async () => {
    try {
      const data = await api('/me/appeals?limit=50');
      if (seq !== state.renderSeq) return;
      const items = Array.isArray(data?.items) ? data.items : [];
      const box = document.getElementById('my-appeals-content');
      if (!box) return;
      box.innerHTML = `
        <div class="enforce-head"><div><div class="enforce-title">我的申诉</div><div class="enforce-subtitle">只展示你本人对处置记录提交的申诉及复核结果。</div></div></div>
        ${
          items.length
            ? `<div class="enforce-list">${items
                .map((appeal) => {
                  const a = originalAppealFields(appeal);
                  return `<div class="enforce-card">
                    <div class="enforce-card-top"><span class="enforce-case-type">${escapeHtml(a.statusLabel)}</span><span class="enforce-case-status">${escapeHtml(a.createdText)}</span></div>
                    <div class="enforce-book-title">${escapeHtml(appeal.listing?.title || appeal.case?.listingId || '关联书目')}</div>
                    <div class="enforce-kv"><span class="enforce-k">处置类型</span><span>${escapeHtml(CASE_TYPE_LABELS[appeal.case?.caseType] || appeal.case?.caseType || '—')} · ${escapeHtml(reasonLabel(appeal.case?.reasonCode))}</span></div>
                    <div class="enforce-kv"><span class="enforce-k">申诉说明</span><span class="enforce-v">${escapeHtml(appeal.statement)}</span></div>
                    ${Array.isArray(appeal.evidenceRefs) && appeal.evidenceRefs.length ? `<div class="enforce-kv"><span class="enforce-k">文本证据引用</span><div class="enforce-evidence">${appeal.evidenceRefs.map((ref) => `<div>${escapeHtml(ref)}</div>`).join('')}</div></div>` : ''}
                    <div class="enforce-kv"><span class="enforce-k">复核状态 / 说明</span><span class="enforce-v">${escapeHtml(a.decidedText)} · ${escapeHtml(a.decisionNote)}</span></div>
                    ${appeal.resultingStatus ? `<div class="enforce-kv"><span class="enforce-k">恢复结果</span><span>${escapeHtml(a.resultingStatusLabel)}</span></div>` : ''}
                    <div class="enforce-kv"><span class="enforce-k">受理编号</span><span class="enforce-break">${escapeHtml(appeal.id)}</span></div>
                  </div>`;
                })
                .join('')}</div>`
            : `<div class="enforce-state"><div class="enforce-state-title">还没有提交过申诉</div><div class="enforce-state-copy">若书目被处置，可在“处置记录与申诉”中查看详情并提交申诉。</div><button class="primary-button" type="button" id="appeals-go-enf">查看处置记录</button></div>`
        }
      `;
      document.getElementById('appeals-go-enf')?.addEventListener('click', () => navigate('/enforcement'));
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('my-appeals-content');
      if (!box) return;
      box.innerHTML = `<div class="enforce-state"><div class="enforce-state-title">申诉记录没有加载成功</div><div class="enforce-state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button" type="button" id="appeals-retry">重新加载</button></div>`;
      document.getElementById('appeals-retry')?.addEventListener('click', () => renderRoute());
    }
  })();
}

/* ---------- Profile ---------- */

function renderProfile(seq) {
  setShell(
    `<div class="orig-ui">${wxNav('我的')}<div class="profile-page" id="profile-content"><div class="state-card profile-state"><div class="state-title">正在核对登录信息…</div></div></div></div>`,
    'profile',
  );
  (async () => {
    try {
      const [me, sellerReservations] = await Promise.all([
        api('/me'),
        apiEnvelope('/me/reservations?role=seller&limit=1').catch(() => null),
      ]);
      if (seq !== state.renderSeq) return;
      state.me = me;
      const pendingReservationCount = Number(sellerReservations?.meta?.pendingCount) || 0;
      const box = document.getElementById('profile-content');
      if (!box) return;
      const onSaleCount = Number(me.onSaleCount) || 0;
      const completedDeals = Number(me.completedDeals) || 0;
      const verificationLabel = ORIGINAL_VERIFY_LABELS[me.campusVerificationStatus] || '未认证';
      const banned = me.status === 'BANNED';
      box.innerHTML = `
        <div class="reader-card">
          <div class="reader-card-top"><span class="reader-card-label">书巷 · 读者证</span><span class="reader-card-status">本校在册</span></div>
          <div class="reader-main">
            <img class="reader-avatar" src="${escapeHtml(originalAvatarUrl(me.avatarKey))}" alt="" />
            <div class="reader-info">
              <div class="reader-name serif">${escapeHtml(me.nickname || '同学')}</div>
              <div class="reader-badges">
                ${verificationLabel === '已认证' ? '<span class="reader-verified">本校已认证</span>' : ''}
                ${completedDeals > 0 ? `<span class="reader-deals">已成交 ${completedDeals} 本</span>` : ''}
              </div>
              ${me.studentIdMasked ? `<div class="reader-id">学号 ${escapeHtml(me.studentIdMasked)}</div>` : ''}
            </div>
          </div>
        </div>
        ${banned ? '<div class="banned-notice">账号当前为只读状态，可查看本人记录与申诉，暂不能发布、留言或预约。是否解封由运营人工决定，申诉不会自动解封或恢复书目。</div>' : ''}
        <div class="task-grid">
          <a class="task-block" href="#/my-listings">
            <div class="task-head"><span class="task-title">我的发布</span><span class="icon-arrow"></span></div>
            <div class="task-summary">${onSaleCount > 0 ? `<span class="task-count">${onSaleCount}</span><span class="task-unit"> 本在售</span>` : '<span>查看全部状态</span>'}</div>
          </a>
          <a class="task-block" href="#/reservations?role=buyer">
            <div class="task-head"><span class="task-title">我的预约</span><span class="icon-arrow"></span></div>
            <div class="task-summary">${pendingReservationCount > 0 ? `<span class="task-dot"></span><span class="task-count">${pendingReservationCount}</span><span class="task-unit"> 个待确认</span>` : '<span>我发起的 / 收到的</span>'}</div>
          </a>
        </div>
        <div class="group-title">记录与帮助</div>
        <div class="group-list">
          <a class="group-row" href="#/enforcement"><span class="row-glyph glyph-record"></span><span class="row-title">处置记录与申诉</span><span class="icon-arrow"></span></a>
          <a class="group-row" href="#/my-reports"><span class="row-glyph glyph-report"></span><span class="row-title">我的举报</span><span class="icon-arrow"></span></a>
          <a class="group-row" href="#/info?topic=safety"><span class="row-glyph glyph-safety"></span><span class="row-main"><span class="row-title">交易安全须知</span><span class="row-summary">当面验书再付款，平台不代收货款或定金</span></span><span class="icon-arrow"></span></a>
          <a class="group-row" href="#/info?topic=privacy"><span class="row-glyph glyph-privacy"></span><span class="row-title">隐私政策</span><span class="icon-arrow"></span></a>
        </div>
        <div class="group-title">账号</div>
        <div class="group-list">
          <a class="group-row" href="#/profile-edit"><span class="row-glyph glyph-user"></span><span class="row-title">个人资料</span><span class="icon-arrow"></span></a>
          <a class="group-row" href="#/change-password"><span class="row-glyph glyph-lock"></span><span class="row-title">修改密码</span><span class="icon-arrow"></span></a>
          <a class="group-row" href="#/info?type=delete"><span class="row-glyph glyph-delete"></span><span class="row-title">账号注销与数据删除</span><span class="icon-arrow"></span></a>
        </div>
        <button class="logout-button" id="logout-button" type="button">退出登录</button>
      `;
      document.getElementById('logout-button')?.addEventListener('click', logout);
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('profile-content');
      if (!box) return;
      box.innerHTML = `<div class="state-card profile-state">
        <div class="state-symbol">!</div>
        <div class="state-title">个人信息没有加载成功</div>
        <div class="state-copy">${escapeHtml(error.message || '请稍后重试')}</div>
        <button class="primary-button state-button" type="button" id="profile-retry">重新加载</button>
      </div>`;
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
  let step = 1;
  let ticket = '';
  let verifiedId = '';
  let agreeTerms = false;
  setShell(`<div class="orig-ui auth-screen">${wxNav('书巷', { backHref: '#/login' })}<div id="register-root"></div></div>`);
  const root = document.getElementById('register-root');

  const paint = () => {
    if (step === 1) {
      root.innerHTML = `
        <div class="register-page">
          <div class="register-hero">
            <div class="register-wordmark serif">书巷</div>
            <div class="register-hero-line">创建账号 · 仅限本校在册学生</div>
            <div class="register-hero-note">学号仅用于身份核验，不会公开展示</div>
          </div>
          <div class="register-body">
            <div class="steps">
              <div class="step step-active"><span class="step-no">1</span><span>核验学号</span></div>
              <div class="step-line"></div>
              <div class="step"><span class="step-no">2</span><span>设置账号</span></div>
            </div>
            <div class="register-title serif">核验学号</div>
            <div class="register-subtitle">学号仅用于身份核验，不会公开展示</div>
            <div class="field">
              <span class="field-label">学号</span>
              <div class="input-wrap"><input class="input-inner" id="reg-student-id" maxlength="32" placeholder="请输入学号" autocapitalize="characters" autocomplete="username" /></div>
              <div class="field-error" id="reg-verify-error" style="display:none"></div>
            </div>
            <button class="primary-button" id="reg-next" type="button">下一步</button>
            <div class="verify-extra" id="reg-extra-login" style="display:none"><span class="btn-text" id="reg-go-login">去登录</span></div>
            <div class="register-foot"><span class="muted">已有账号？</span><span class="register-link" id="reg-foot-login">直接登录</span></div>
          </div>
        </div>
      `;
      const input = document.getElementById('reg-student-id');
      const button = document.getElementById('reg-next');
      const errorEl = document.getElementById('reg-verify-error');
      const extra = document.getElementById('reg-extra-login');
      const verify = async () => {
        const studentId = input.value.trim();
        errorEl.style.display = 'none';
        extra.style.display = 'none';
        if (!/^[A-Za-z0-9]{4,20}$/.test(studentId)) {
          errorEl.textContent = '请输入正确的学号';
          errorEl.style.display = 'block';
          return;
        }
        button.disabled = true;
        button.textContent = '正在核验…';
        try {
          const result = await api('/auth/student-verify', { method: 'POST', auth: false, body: { studentId } });
          ticket = result.ticket;
          verifiedId = studentId;
          step = 2;
          paint();
        } catch (error) {
          const message = error.message || '核验服务暂时不可用，请稍后再试';
          errorEl.textContent = message;
          errorEl.style.display = 'block';
          if (message.includes('已注册')) {
            extra.style.display = 'block';
            document.getElementById('reg-go-login')?.addEventListener('click', () => navigate('/login'));
          }
          button.disabled = false;
          button.textContent = '下一步';
        }
      };
      button.addEventListener('click', verify);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          verify();
        }
      });
      document.getElementById('reg-foot-login')?.addEventListener('click', () => navigate('/login'));
      return;
    }

    root.innerHTML = `
      <div class="register-page">
        <div class="register-hero">
          <div class="register-wordmark serif">书巷</div>
          <div class="register-hero-line">创建账号 · 仅限本校在册学生</div>
          <div class="register-hero-note">学号仅用于身份核验，不会公开展示</div>
        </div>
        <div class="register-body">
          <div class="steps">
            <div class="step step-done"><span class="step-no">1</span><span>核验学号</span></div>
            <div class="step-line"></div>
            <div class="step step-active"><span class="step-no">2</span><span>设置账号</span></div>
          </div>
          <div class="verified-banner">已通过本校学号核验 · ${escapeHtml(verifiedId)}</div>
          <div class="register-title serif">设置账号</div>
          <div class="field">
            <span class="field-label">密码</span>
            <div class="input-wrap"><input class="input-inner" id="reg-password" type="password" maxlength="20" placeholder="8–20 位字母与数字组合" autocomplete="new-password" /><span class="input-accessory" id="reg-toggle">显示</span></div>
            <div class="field-error" id="reg-password-error" style="display:none"></div>
            <div class="field-hint" id="reg-password-hint">8–20 位，需同时包含字母与数字，不能与学号相同</div>
          </div>
          <div class="field">
            <span class="field-label">确认密码</span>
            <div class="input-wrap"><input class="input-inner" id="reg-confirm" type="password" maxlength="20" placeholder="再次输入密码" autocomplete="new-password" /></div>
            <div class="field-error" id="reg-confirm-error" style="display:none"></div>
          </div>
          <div class="field">
            <span class="field-label">公开昵称（选填）</span>
            <div class="input-wrap"><input class="input-inner" id="reg-nickname" maxlength="12" placeholder="2–12 个字，不填将自动生成" autocomplete="nickname" /></div>
            <div class="field-error" id="reg-nickname-error" style="display:none"></div>
          </div>
          <div class="terms-row" id="reg-terms-row">
            <div class="checkbox ${agreeTerms ? 'checkbox-checked' : ''}" id="reg-checkbox"><div class="checkbox-tick" id="reg-tick">${agreeTerms ? '✓' : ''}</div></div>
            <div class="terms-copy">我已阅读并同意 <span class="register-link" id="reg-terms-link">《用户协议》</span> 与 <span class="register-link" id="reg-privacy-link">《隐私政策》</span></div>
          </div>
          <div class="feedback feedback-error" id="reg-feedback" style="display:none"></div>
          <button class="primary-button" id="reg-submit" type="button">完成注册并进入书巷</button>
          <div class="register-foot"><span class="register-link" id="reg-reset">重新填写学号</span></div>
        </div>
      </div>
    `;
    const passwordInput = document.getElementById('reg-password');
    const confirmInput = document.getElementById('reg-confirm');
    const nicknameInput = document.getElementById('reg-nickname');
    const errorEls = {
      password: document.getElementById('reg-password-error'),
      confirm: document.getElementById('reg-confirm-error'),
      nickname: document.getElementById('reg-nickname-error'),
    };
    const feedbackEl = document.getElementById('reg-feedback');
    const submitButton = document.getElementById('reg-submit');
    const showFieldError = (key, message) => {
      const el = errorEls[key];
      if (!el) return;
      el.textContent = message;
      el.style.display = message ? 'block' : 'none';
    };
    const toggle = document.getElementById('reg-toggle');
    toggle.addEventListener('click', () => {
      const show = passwordInput.type === 'password';
      passwordInput.type = confirmInput.type = show ? 'text' : 'password';
      toggle.textContent = show ? '隐藏' : '显示';
    });
    const termsRow = document.getElementById('reg-terms-row');
    const checkbox = document.getElementById('reg-checkbox');
    const tick = document.getElementById('reg-tick');
    termsRow.addEventListener('click', (event) => {
      if (event.target.closest('.register-link')) return;
      agreeTerms = !agreeTerms;
      checkbox.classList.toggle('checkbox-checked', agreeTerms);
      tick.textContent = agreeTerms ? '✓' : '';
    });
    document.getElementById('reg-terms-link')?.addEventListener('click', (event) => {
      event.stopPropagation();
      openTextModal('用户协议', [
        '欢迎使用书巷。书巷是面向本校学生的二手书流转平台。',
        '请使用真实、合法的身份信息发布与交流，不得发布违禁书刊、虚假信息或实施诈骗、骚扰等行为。',
        '平台不代收货款或定金，建议在校内公共场所当面验书后再交易。',
      ]);
    });
    document.getElementById('reg-privacy-link')?.addEventListener('click', (event) => {
      event.stopPropagation();
      openTextModal('隐私政策', [
        '学号仅用于校内身份核验，只保存 HMAC 摘要与脱敏展示形式，不会公开完整学号。',
        '昵称、头像、发布的二手书信息与站内消息会在平台内展示或保存，用于提供交易与沟通功能。',
        '本演示环境仅用于功能展示，请勿填写真实敏感个人信息。',
      ]);
    });
    document.getElementById('reg-reset')?.addEventListener('click', () => {
      step = 1;
      ticket = '';
      verifiedId = '';
      agreeTerms = false;
      paint();
    });
    submitButton.addEventListener('click', async () => {
      feedbackEl.style.display = 'none';
      showFieldError('password', '');
      showFieldError('confirm', '');
      showFieldError('nickname', '');
      const password = passwordInput.value;
      const confirmPassword = confirmInput.value;
      const nickname = nicknameInput.value.trim();
      const passwordError = passwordRuleError(password, verifiedId);
      if (passwordError) {
        showFieldError('password', passwordError);
        return;
      }
      if (password !== confirmPassword) {
        showFieldError('confirm', '两次输入的密码不一致');
        return;
      }
      if (nickname && (safeLength(nickname) < 2 || safeLength(nickname) > 12)) {
        showFieldError('nickname', '昵称需为 2–12 个字');
        return;
      }
      if (!agreeTerms) {
        feedbackEl.textContent = '请先阅读并同意《用户协议》与《隐私政策》';
        feedbackEl.style.display = 'block';
        return;
      }
      submitButton.disabled = true;
      submitButton.textContent = '正在创建账号…';
      try {
        const result = await api('/auth/register', {
          method: 'POST',
          auth: false,
          body: {
            verificationTicket: ticket,
            password,
            confirmPassword,
            ...(nickname ? { nickname } : {}),
            avatarKey: 'avatar_default',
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
        const message = error.message || '注册失败，请稍后重试';
        if (error.code === 'VERIFICATION_TICKET_EXPIRED' || message.includes('核验已失效')) {
          feedbackEl.textContent = '学号核验已失效，请重新核验';
        } else {
          feedbackEl.textContent = message;
        }
        feedbackEl.style.display = 'block';
        submitButton.disabled = false;
        submitButton.textContent = '完成注册并进入书巷';
      }
    });
  };
  paint();
}

function renderForgotPassword() {
  setShell(`
    <div class="orig-ui">
      ${wxNav('书巷', { backHref: '#/login' })}
      <div class="page-shell">
        <div class="page-heading serif">找回密码</div>
        <div class="page-subheading">当前版本需要通过校内运营人工核验后重置密码。</div>
        <div class="card">
          <div class="section-title">需要准备什么</div>
          <div class="steps-copy">1. 本人学生证或校园卡（仅用于当面核验，不拍照留存）。</div>
          <div class="steps-copy">2. 注册时使用的学号；如记得昵称可一并告知，便于快速定位账号。</div>
          <div class="steps-copy">3. 运营不会向你索要原密码、验证码或要求转账；核验项不使用公开可见的生日、姓名拼音。</div>
        </div>
        <div class="card">
          <div class="section-title">后续方式</div>
          <div class="card-copy">微信绑定或手机号验证找回将作为账号辅助能力在后续版本开放；开放后仍以学号 + 密码为主，不强制绑定手机号。</div>
        </div>
        <a class="primary-button" href="#/login" style="display:flex">返回登录</a>
      </div>
    </div>
  `);
}

function renderVerification(seq) {
  setShell(`<div class="orig-ui">${wxNav('待核验', { backHref: '#/profile' })}<div class="page-shell verification-shell" id="verification-content"><div class="state-card"><div class="state-title">正在核对状态…</div></div></div></div>`);
  (async () => {
    try {
      const user = await api('/me');
      if (seq !== state.renderSeq) return;
      state.me = user;
      if (user.campusVerificationStatus === 'VERIFIED') {
        toast('已完成校内认证');
        navigate('/home');
        return;
      }
      let latestReason = '';
      let latestSubmittedAt = '';
      try {
        const status = await api('/verification/status');
        latestReason = status.latest?.decisionReason || '';
        latestSubmittedAt = formatDateTime(status.latest?.submittedAt);
      } catch {
        /* supplementary */
      }
      const box = document.getElementById('verification-content');
      if (!box) return;
      const label = ORIGINAL_VERIFY_LABELS[user.campusVerificationStatus] || '未认证';
      const statusLabelText = user.campusVerificationStatus;
      box.innerHTML = `
        <div class="page-heading serif">待核验</div>
        <div class="page-subheading">仅在学号无法实时匹配、转入人工复核时需要等待。</div>
        <div class="card">
          <div class="status-row">
            <div><div class="card-kicker">当前账号</div><div class="card-title">${escapeHtml(user.nickname)}</div></div>
            <span class="tag tag-brass">${escapeHtml(label)}</span>
          </div>
          ${latestSubmittedAt !== '' ? `<div class="info-line">${escapeHtml(latestSubmittedAt)} 提交人工复核</div>` : ''}
          ${latestReason ? `<div class="feedback feedback-warn">复核说明：${escapeHtml(latestReason)}</div>` : ''}
        </div>
        ${
          statusLabelText === 'PENDING'
            ? `<div class="card"><div class="section-title">待核验期间</div><div class="card-copy">可查看复核进度或退出登录；核验通过前不能浏览书目、发布或预约。</div></div>`
            : `<div class="card"><div class="section-title">当前无法进入书巷</div><div class="card-copy">请退出后重新登录；尚未注册的同学可返回登录页重新核验学号。</div></div>`
        }
        <div class="auth-msg" id="verify-msg"></div>
        <div class="verification-actions">
          <button class="secondary-button" type="button" id="verify-refresh">刷新状态</button>
          <button class="logout-button" type="button" id="verify-logout">退出登录</button>
        </div>
      `;
      document.getElementById('verify-refresh')?.addEventListener('click', () => renderRoute());
      document.getElementById('verify-logout')?.addEventListener('click', logout);
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('verification-content');
      if (!box) return;
      box.innerHTML = `<div class="feedback feedback-error">${escapeHtml(error.message || '核验状态加载失败，请稍后重试')}</div>
        <div class="verification-actions"><button class="secondary-button" type="button" id="verify-retry">重新加载</button><button class="logout-button" type="button" id="verify-logout">退出登录</button></div>`;
      document.getElementById('verify-retry')?.addEventListener('click', () => renderRoute());
      document.getElementById('verify-logout')?.addEventListener('click', logout);
    }
  })();
}

/* ---------- Profile edit / change password / info ---------- */

function renderProfileEdit(seq) {
  setShell(`<div class="orig-ui">${wxNav('个人资料', { backHref: '#/profile' })}<div class="page-shell" id="profile-edit-content"><div class="state-card profile-state"><div class="state-title">正在核对登录信息…</div></div></div></div>`);
  (async () => {
    try {
      const me = await api('/me');
      if (seq !== state.renderSeq) return;
      state.me = me;
      const box = document.getElementById('profile-edit-content');
      if (!box) return;
      let presetKey = AVATAR_PRESETS[me.avatarKey] ? me.avatarKey : '';
      let previewAvatar = me.avatarKey || 'avatar_default';
      const choices = Object.entries(AVATAR_PRESETS)
        .map(
          ([key, meta]) => `<div class="avatar-choice ${key === previewAvatar ? 'avatar-choice-active' : ''}" data-preset="${key}" role="button" tabindex="0">
            <img class="avatar-choice-img" src="/assets/avatars/${key}.png" alt="" />
            <span class="avatar-choice-label">${escapeHtml(meta.label)}</span>
          </div>`,
        )
        .join('');
      box.innerHTML = `
        <div class="page-heading serif">个人资料</div>
        <div class="page-subheading">公开页只展示昵称、头像与认证标识。</div>
        <div class="field">
          <span class="field-label">头像</span>
          <div class="avatar-preview-row">
            <img class="avatar-preview" id="pe-avatar-preview" src="${escapeHtml(originalAvatarUrl(previewAvatar))}" alt="" />
            <div class="avatar-preview-side">
              <button class="avatar-upload-button" id="pe-upload-btn" type="button">上传自定义头像</button>
              <input id="pe-avatar-file" type="file" accept="image/jpeg,image/png,image/webp" hidden />
              <div class="field-hint">支持 JPG、PNG、WebP，单张不超过 5MB；也可在下方选择预设头像。</div>
            </div>
          </div>
        </div>
        <div class="field">
          <span class="field-label">公开昵称</span>
          <div class="input-wrap"><input class="input-inner" id="pe-nickname" maxlength="12" value="${escapeHtml(me.nickname || '')}" placeholder="2–12 个字" /></div>
          <div class="field-error" id="pe-nickname-error" style="display:none"></div>
          <div class="field-hint">2–12 个字，请勿使用学号或联系方式</div>
        </div>
        <div class="field">
          <span class="field-label">预设头像</span>
          <div class="avatar-choices" id="pe-presets">${choices}</div>
          <div class="field-hint" id="pe-custom-hint" style="${previewAvatar.startsWith('/uploads/avatars/') ? '' : 'display:none'}">当前使用自定义头像；选择预设头像并保存后会替换自定义头像。</div>
        </div>
        <div class="feedback feedback-success" id="pe-feedback" style="display:none"></div>
        <button class="primary-button" id="pe-save" type="button">保存修改</button>
      `;
      const previewEl = document.getElementById('pe-avatar-preview');
      const feedbackEl = document.getElementById('pe-feedback');
      const customHint = document.getElementById('pe-custom-hint');
      const showFeedback = (message, isError = false) => {
        feedbackEl.textContent = message;
        feedbackEl.className = `feedback ${isError ? 'feedback-error' : 'feedback-success'}`;
        feedbackEl.style.display = message ? 'block' : 'none';
      };
      const updatePreview = () => {
        previewEl.src = originalAvatarUrl(previewAvatar);
        customHint.style.display = previewAvatar.startsWith('/uploads/avatars/') ? 'block' : 'none';
        box.querySelectorAll('.avatar-choice').forEach((node) => node.classList.toggle('avatar-choice-active', node.dataset.preset === previewAvatar));
      };
      box.querySelectorAll('.avatar-choice').forEach((node) => {
        const choose = () => {
          presetKey = node.dataset.preset;
          previewAvatar = presetKey;
          showFeedback('');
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
          showFeedback('只支持 JPG / PNG / WebP 图片', true);
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          showFeedback('单张图片不能超过 5MB', true);
          return;
        }
        uploadButton.disabled = true;
        uploadButton.textContent = '头像上传中…';
        showFeedback('');
        try {
          const formData = new FormData();
          formData.append('file', file);
          const updated = await api('/me/avatar', { method: 'POST', body: formData });
          state.me = updated;
          previewAvatar = updated.avatarKey;
          presetKey = '';
          updatePreview();
          showFeedback('头像上传成功，请保存其他资料');
        } catch (error) {
          showFeedback(error.message || '头像上传失败，请重试', true);
        } finally {
          uploadButton.disabled = false;
          uploadButton.textContent = '上传自定义头像';
        }
      });
      const nicknameInput = document.getElementById('pe-nickname');
      const nicknameError = document.getElementById('pe-nickname-error');
      const saveButton = document.getElementById('pe-save');
      saveButton.addEventListener('click', async () => {
        showFeedback('');
        nicknameError.style.display = 'none';
        const nickname = nicknameInput.value.trim();
        if (safeLength(nickname) < 2 || safeLength(nickname) > 12) {
          nicknameError.textContent = '昵称需为 2–12 个字';
          nicknameError.style.display = 'block';
          return;
        }
        saveButton.disabled = true;
        saveButton.textContent = '正在保存…';
        try {
          const payload = { nickname };
          if (presetKey) payload.avatarKey = presetKey;
          const updated = await api('/me', { method: 'PUT', body: payload });
          state.me = updated;
          toast('资料已更新');
          if (seq === state.renderSeq) navigate('/profile');
        } catch (error) {
          showFeedback(error.message || '保存失败，请稍后重试', true);
          saveButton.disabled = false;
          saveButton.textContent = '保存修改';
        }
      });
    } catch (error) {
      if (seq !== state.renderSeq) return;
      const box = document.getElementById('profile-edit-content');
      if (!box) return;
      box.innerHTML = `<div class="state-card profile-state"><div class="state-symbol">!</div><div class="state-title">个人信息没有加载成功</div><div class="state-copy">${escapeHtml(error.message || '请稍后重试')}</div><button class="primary-button state-button" type="button" id="pe-back">返回我的</button></div>`;
      document.getElementById('pe-back')?.addEventListener('click', () => navigate('/profile'));
    }
  })();
}

function renderChangePassword(seq) {
  setShell(`
    <div class="orig-ui">
      ${wxNav('修改密码', { backHref: '#/profile' })}
      <div class="page-shell">
        <div class="page-heading serif">修改密码</div>
        <div class="page-subheading">修改成功后，其他设备上的登录会自动退出。</div>
        <div class="field">
          <span class="field-label">当前密码</span>
          <div class="input-wrap"><input class="input-inner" id="cp-current" type="password" maxlength="20" placeholder="请输入当前密码" autocomplete="current-password" /><span class="input-accessory" id="cp-toggle">显示</span></div>
          <div class="field-error" id="cp-current-error" style="display:none"></div>
        </div>
        <div class="field">
          <span class="field-label">新密码</span>
          <div class="input-wrap"><input class="input-inner" id="cp-new" type="password" maxlength="20" placeholder="8–20 位字母与数字组合" autocomplete="new-password" /></div>
          <div class="field-error" id="cp-new-error" style="display:none"></div>
          <div class="field-hint" id="cp-new-hint">8–20 位，需同时包含字母与数字</div>
        </div>
        <div class="field">
          <span class="field-label">确认新密码</span>
          <div class="input-wrap"><input class="input-inner" id="cp-confirm" type="password" maxlength="20" placeholder="再次输入新密码" autocomplete="new-password" /></div>
          <div class="field-error" id="cp-confirm-error" style="display:none"></div>
        </div>
        <div class="feedback feedback-error" id="cp-feedback" style="display:none"></div>
        <button class="primary-button" id="cp-submit" type="button">确认修改</button>
      </div>
    </div>
  `);
  const currentInput = document.getElementById('cp-current');
  const newInput = document.getElementById('cp-new');
  const confirmInput = document.getElementById('cp-confirm');
  const feedbackEl = document.getElementById('cp-feedback');
  const errorEls = {
    current: document.getElementById('cp-current-error'),
    new: document.getElementById('cp-new-error'),
    confirm: document.getElementById('cp-confirm-error'),
  };
  const showField = (key, message) => {
    errorEls[key].textContent = message;
    errorEls[key].style.display = message ? 'block' : 'none';
  };
  const toggle = document.getElementById('cp-toggle');
  toggle.addEventListener('click', () => {
    const show = currentInput.type === 'password';
    currentInput.type = newInput.type = confirmInput.type = show ? 'text' : 'password';
    toggle.textContent = show ? '隐藏' : '显示';
  });
  const button = document.getElementById('cp-submit');
  button.addEventListener('click', async () => {
    feedbackEl.style.display = 'none';
    showField('current', '');
    showField('new', '');
    showField('confirm', '');
    const currentPassword = currentInput.value;
    const newPassword = newInput.value;
    const confirmPassword = confirmInput.value;
    if (!currentPassword) {
      showField('current', '请输入当前密码');
      return;
    }
    const ruleError = passwordRuleError(newPassword);
    if (ruleError) {
      showField('new', ruleError);
      return;
    }
    if (newPassword !== confirmPassword) {
      showField('confirm', '两次输入的密码不一致');
      return;
    }
    button.disabled = true;
    button.textContent = '正在保存…';
    try {
      await api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword, confirmPassword } });
      toast('密码修改成功');
      if (seq === state.renderSeq) navigate('/profile');
    } catch (error) {
      if (error.code === 'CURRENT_PASSWORD_INCORRECT') showField('current', error.message || '当前密码不正确');
      else if (error.code === 'PASSWORD_MISMATCH') showField('confirm', error.message || '两次输入的密码不一致');
      else if (error.code === 'PASSWORD_INVALID' || error.code === 'PASSWORD_UNCHANGED') showField('new', error.message || '新密码不符合要求');
      else {
        feedbackEl.textContent = error.message || '修改失败，请稍后重试';
        feedbackEl.style.display = 'block';
      }
      button.disabled = false;
      button.textContent = '确认修改';
    }
  });
}

const INFO_CONTENTS = {
  safety: {
    title: '交易安全须知',
    updated: '线下当面交易，平台不代收货款、不收取定金。',
    sections: [
      { heading: '当面验书', paragraphs: ['请选择校内公共地点，在约定时段内当面核对书名、版次、成色与附件。', '成色为卖家自述，平台书封为示意图、非实物照片，一切以实物为准。'] },
      { heading: '当面付款', paragraphs: ['确认无误后再付款，书款由双方线下当面结清；平台不提供担保交易，也不收取任何费用。', '不要提前转账、支付定金或点击陌生链接。'] },
      { heading: '遇到问题', paragraphs: ['发现虚假信息、违禁书目或骚扰行为，可在书目详情或消息页发起举报。', '对处置结果有异议，可在“处置记录与申诉”中提交本人申诉。'] },
    ],
  },
  privacy: {
    title: '隐私政策摘要',
    updated: '适用于书巷校内二手书流转小程序',
    sections: [
      { heading: '我们收集什么', paragraphs: ['学号仅用于与学校在册名册比对核验身份，服务端只保存学号哈希与脱敏形式，不向其他用户展示。', '密码仅保存加盐哈希，不记录明文；公开页只展示昵称、预设头像、认证标识与成交数。', '搜索历史仅保存在本机当前账号下，可随时清空。'] },
      { heading: '我们如何使用', paragraphs: ['用于登录、身份核验、书目展示、留言与预约履约，以及违规内容的处置与申诉。', '不将学号、姓名、院系、手机号用于非必要分析，不向其他用户公开。'] },
      { heading: '你的权利', paragraphs: ['可在“个人资料”修改昵称与预设头像，在“修改密码”后退出其他设备会话。', '账号注销与数据删除按合规留存规则处理，详见“账号注销与数据删除”。'] },
    ],
  },
  terms: {
    title: '用户协议摘要',
    updated: '使用书巷即表示同意以下约定',
    sections: [
      { heading: '账号', paragraphs: ['仅限本校在册学生使用，一个学号只能对应一个有效账号；不得借用、转卖账号或代他人发布。', '请妥善保管密码，连续多次登录失败会临时锁定账号。'] },
      { heading: '发布与交易', paragraphs: ['书目信息须真实、完整，不得发布违禁书目、虚假信息或引流广告。', '平台仅提供信息展示与线下交易撮合，不代收货款、不担保交易。'] },
      { heading: '违规处理', paragraphs: ['对违规书目可强制下架或永久移除，对违规账号可限制发布、留言、预约直至封禁。', '处置会保留记录并支持本人在规定期限内申诉。'] },
    ],
  },
  delete: {
    title: '账号注销与数据删除',
    updated: '账号注销生效后不可恢复，请谨慎操作。',
    sections: [
      { heading: '如何申请', paragraphs: ['当前版本请通过校内运营服务点人工核验身份后提交注销申请；在线自助入口将在后续版本开放。', '运营核验后会在合理期限内处理并告知结果。'] },
      { heading: '处理范围', paragraphs: ['注销生效后无法再登录；本机搜索历史将随退出清除。', '历史书目与交易记录按合规留存规则处理，法律法规要求留存的记录不会立即删除。', '在售书目与待处理预约会在注销生效前按规则下架或结束。'] },
    ],
  },
};

function renderInfo(route) {
  const type = route.query.get('type') || route.query.get('topic') || '';
  const doc = INFO_CONTENTS[type] || { title: '说明', updated: '', sections: [] };
  const back = ['safety', 'privacy', 'delete'].includes(type) ? '#/profile' : '#/login';
  setShell(`
    <div class="orig-ui">
      ${wxNav(doc.title, { backHref: back })}
      <div class="page-shell">
        <div class="page-heading serif">${escapeHtml(doc.title)}</div>
        ${doc.updated ? `<div class="info-updated">${escapeHtml(doc.updated)}</div>` : ''}
        ${doc.sections.map((section) => `<div class="info-section"><div class="section-title">${escapeHtml(section.heading)}</div>${section.paragraphs.map((p) => `<div class="info-paragraph">${escapeHtml(p)}</div>`).join('')}</div>`).join('')}
      </div>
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
    case 'search':
      renderSearch(seq, route);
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
      if (event.target.classList.contains('cover-real')) {
        const fallback = event.target.dataset.fallback;
        if (fallback && event.target.getAttribute('src') !== fallback) {
          event.target.src = fallback;
          return;
        }
        event.target.classList.add('is-broken');
        event.target.closest('.cover')?.classList.remove('has-image');
        return;
      }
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
