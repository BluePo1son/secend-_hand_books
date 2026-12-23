import { beforeEach, describe, expect, it, vi } from 'vitest';

interface MessagesPage {
  data: { heading: string; notice: string };
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
}

let definition: Omit<MessagesPage, 'data' | 'setData'> & { data: MessagesPage['data'] };
const request = vi.fn();
let storage: Map<string, unknown>;
let reLaunches: string[];

function createPage(): MessagesPage {
  const page = Object.create(definition) as MessagesPage;
  page.data = { ...definition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  request.mockReset();
  storage = new Map();
  reLaunches = [];
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => {
    definition = value;
  };
  (globalThis as Record<string, unknown>).wx = {
    request,
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    reLaunch: ({ url }: { url: string }) => reLaunches.push(url),
    redirectTo: vi.fn(),
  };
  await import('../miniprogram/pages/messages/index');
});

describe('static messages M3 placeholder guard', () => {
  it('does not render as an unauthenticated direct-entry page and makes no conversation API request', async () => {
    const page = createPage();

    await page.onShow();

    expect(reLaunches).toEqual(['/pages/index/index']);
    expect(request).not.toHaveBeenCalled();
    expect(page.data.notice).toContain('不会请求会话数据');
  });
});
