import { beforeEach, describe, expect, it, vi } from 'vitest';

interface PlaceholderPage {
  data: {
    title: string;
    milestone: string;
    description: string;
    notes: string[];
  };
  setData(patch: Record<string, unknown>): void;
  onLoad(options: { feature?: string }): void;
  onShow(): Promise<void>;
  onGoHomeTap(): void;
}

let definition: Omit<PlaceholderPage, 'data' | 'setData'> & { data: PlaceholderPage['data'] };
const request = vi.fn();
let switchedTabs: string[];
let reLaunches: string[];
let redirects: string[];
let storage: Map<string, unknown>;

function createPage(): PlaceholderPage {
  const page = Object.create(definition) as PlaceholderPage;
  page.data = { ...definition.data, notes: [] };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  request.mockReset();
  switchedTabs = [];
  reLaunches = [];
  redirects = [];
  storage = new Map();
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => {
    definition = value;
  };
  (globalThis as Record<string, unknown>).wx = {
    request,
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    reLaunch: ({ url }: { url: string }) => reLaunches.push(url),
    redirectTo: ({ url }: { url: string }) => redirects.push(url),
    switchTab: ({ url }: { url: string }) => switchedTabs.push(url),
  };
  await import('../miniprogram/pages/placeholder/index');
});

describe('static unknown-feature placeholder page', () => {
  it('treats implemented governance feature names as safe unknown fallback without network requests', () => {
    const page = createPage();
    page.onLoad({ feature: 'report' });
    expect(page.data.title).toBe('功能建设中');
    expect(page.data.milestone).toBe('后续开放');
    expect(page.data.description).toContain('不会请求后端');
    expect(request).not.toHaveBeenCalled();
    page.onGoHomeTap();
    expect(switchedTabs).toEqual(['/pages/home/index']);
  });

  it('no longer exposes implemented report/appeal/enforcement placeholders', () => {
    const page = createPage();
    page.onLoad({ feature: 'booking' });
    expect(page.data.milestone).toBe('后续开放');
    page.onLoad({ feature: 'reservations' });
    expect(page.data.milestone).toBe('后续开放');
    page.onLoad({ feature: 'report' });
    expect(page.data.title).toBe('功能建设中');
    page.onLoad({ feature: 'appeals' });
    expect(page.data.title).toBe('功能建设中');
    page.onLoad({ feature: 'enforcement' });
    expect(page.data.title).toBe('功能建设中');
    expect(page.data.milestone).toBe('后续开放');
    page.onLoad({ feature: 'unknown' });
    expect(page.data.description).toContain('尚未开放');
    expect(request).not.toHaveBeenCalled();
  });

  it('redirects unauthenticated direct access to login without requesting placeholder business data', async () => {
    const page = createPage();
    page.onLoad({ feature: 'report' });

    await page.onShow();

    expect(reLaunches).toEqual(['/pages/index/index']);
    expect(redirects).toEqual([]);
    expect(request).not.toHaveBeenCalled();
  });

  it('redirects an unverified direct visitor to verification using only the auth guard /me', async () => {
    storage.set('shuxiang.session.token', 'pending-token');
    request.mockImplementation((options: { url: string; success(r: { statusCode: number; data: unknown }): void }) => {
      expect(options.url).toBe('http://127.0.0.1:3000/api/v1/me');
      options.success({
        statusCode: 200,
        data: {
          data: {
            id: 'u-1',
            nickname: '审核中同学',
            avatarKey: 'avatar_default',
            campusVerificationStatus: 'PENDING',
            status: 'ACTIVE',
          },
        },
      });
    });
    const page = createPage();
    page.onLoad({ feature: 'booking' });

    await page.onShow();

    expect(redirects).toEqual(['/pages/verification/index']);
    expect(reLaunches).toEqual([]);
    expect(request.mock.calls.map(([options]) => (options as { url: string }).url)).toEqual([
      'http://127.0.0.1:3000/api/v1/me',
    ]);
  });
});
