import { beforeEach, describe, expect, it, vi } from 'vitest';

interface ProfileEditData {
  nickname: string;
  avatarKey: string;
  avatarPreview: string;
  presetKey: string;
  usingCustomAvatar: boolean;
  uploading: boolean;
  saving: boolean;
  nicknameError: string;
  feedback: string;
  feedbackKind: 'success' | 'error' | '';
}

interface ProfileEditPageInstance {
  data: ProfileEditData;
  setData(patch: Record<string, unknown>): void;
  onShow(): Promise<void>;
  onNicknameInput(event: { detail: { value: string } }): void;
  onAvatarTap(event: { currentTarget: { dataset: { key?: string } } }): void;
  onChooseAvatarTap(): Promise<void>;
  onSaveTap(): Promise<void>;
}

type RequestOptions = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: Record<string, unknown>;
  success(response: { statusCode: number; data: unknown }): void;
  fail(error?: unknown): void;
};

type UploadOptions = {
  url: string;
  filePath: string;
  name: string;
  header: Record<string, string>;
  success(response: { statusCode: number; data: string }): void;
  fail(error?: unknown): void;
};

const baseUser = {
  id: 'buyer-1',
  nickname: '陈同学',
  avatarKey: 'avatar_leaf',
  campusVerificationStatus: 'VERIFIED',
  status: 'ACTIVE',
  studentIdMasked: '2023****02',
};

let definition: Omit<ProfileEditPageInstance, 'data' | 'setData'> & { data: ProfileEditData };
const storage = new Map<string, unknown>();
let requests: RequestOptions[];
let uploads: UploadOptions[];
let reply: (request: RequestOptions) => void;
let uploadReply: (options: UploadOptions) => void;
let chosenPaths: string[];
let navigation: string[];

function createPage(): ProfileEditPageInstance {
  const page = Object.create(definition) as ProfileEditPageInstance;
  page.data = { ...definition.data };
  page.setData = (patch) => Object.assign(page.data, patch);
  return page;
}

beforeEach(async () => {
  vi.resetModules();
  storage.clear();
  storage.set('shuxiang.session.token', 'buyer-token');
  requests = [];
  uploads = [];
  navigation = [];
  chosenPaths = ['wxfile://tmp/avatar.jpg'];
  reply = (request) => {
    if (request.url.endsWith('/me') && (!request.method || request.method === 'GET')) {
      request.success({ statusCode: 200, data: { data: baseUser } });
      return;
    }
    throw new Error(`Unexpected request ${request.method} ${request.url}`);
  };
  uploadReply = (options) => {
    options.success({
      statusCode: 200,
      data: JSON.stringify({
        data: { ...baseUser, avatarKey: '/uploads/avatars/buyer-1/11111111-1111-4111-8111-111111111111.jpg' },
      }),
    });
  };
  (globalThis as Record<string, unknown>).Page = (value: typeof definition) => {
    definition = value;
  };
  (globalThis as Record<string, unknown>).wx = {
    getStorageSync: (key: string) => storage.get(key) ?? '',
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
    request: (options: RequestOptions) => {
      requests.push(options);
      reply(options);
    },
    uploadFile: (options: UploadOptions) => {
      uploads.push(options);
      uploadReply(options);
    },
    chooseMedia: ({ success }: { success(result: { tempFiles: Array<{ tempFilePath: string }> }): void }) => {
      success({ tempFiles: chosenPaths.map((tempFilePath) => ({ tempFilePath })) });
    },
    reLaunch: ({ url }: { url: string }) => navigation.push(`reLaunch:${url}`),
  };
  await import('../miniprogram/pages/profile-edit/index');
});

describe('profile edit page avatar upload', () => {
  it('does not overwrite nickname or avatar edits made while the initial profile load is pending', async () => {
    const pendingMe: RequestOptions[] = [];
    reply = (request) => {
      if (request.method === 'GET' && request.url.endsWith('/me')) {
        pendingMe.push(request);
        return;
      }
      throw new Error(`Unexpected request ${request.method} ${request.url}`);
    };
    const page = createPage();
    const showing = page.onShow();
    await vi.waitFor(() => expect(pendingMe).toHaveLength(1));

    page.onNicknameInput({ detail: { value: '新昵称' } });
    page.onAvatarTap({ currentTarget: { dataset: { key: 'avatar_sun' } } });
    pendingMe[0].success({ statusCode: 200, data: { data: baseUser } });
    await showing;

    expect(page.data).toMatchObject({
      nickname: '新昵称',
      presetKey: 'avatar_sun',
      avatarPreview: '/assets/avatars/avatar_sun.png',
      usingCustomAvatar: false,
    });
  });

  it('loads a saved uploaded avatar and renders the backend static URL', async () => {
    reply = (request) =>
      request.success({
        statusCode: 200,
        data: { data: { ...baseUser, avatarKey: '/uploads/avatars/buyer-1/custom.jpg' } },
      });
    const page = createPage();
    await page.onShow();

    expect(requests[0]).toMatchObject({
      url: 'http://127.0.0.1:3000/api/v1/me',
      header: { Authorization: 'Bearer buyer-token' },
    });
    expect(page.data).toMatchObject({
      nickname: '陈同学',
      avatarKey: '/uploads/avatars/buyer-1/custom.jpg',
      avatarPreview: 'http://127.0.0.1:3000/uploads/avatars/buyer-1/custom.jpg',
      presetKey: '',
      usingCustomAvatar: true,
    });
  });

  it('uploads a chosen image to /me/avatar and keeps nickname-only saves from overwriting it', async () => {
    requestReply();
    const page = createPage();
    await page.onShow();
    expect(page.data).toMatchObject({
      presetKey: 'avatar_leaf',
      avatarPreview: '/assets/avatars/avatar_leaf.png',
      usingCustomAvatar: false,
    });

    await page.onChooseAvatarTap();

    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({
      url: 'http://127.0.0.1:3000/api/v1/me/avatar',
      filePath: 'wxfile://tmp/avatar.jpg',
      name: 'file',
      header: { Authorization: 'Bearer buyer-token' },
    });
    expect(page.data).toMatchObject({
      uploading: false,
      avatarKey: '/uploads/avatars/buyer-1/11111111-1111-4111-8111-111111111111.jpg',
      avatarPreview: 'http://127.0.0.1:3000/uploads/avatars/buyer-1/11111111-1111-4111-8111-111111111111.jpg',
      presetKey: '',
      usingCustomAvatar: true,
      feedback: '头像已更新',
      feedbackKind: 'success',
    });

    let savedBody: Record<string, unknown> | undefined;
    reply = (request) => {
      if (request.method === 'PUT' && request.url.endsWith('/me')) {
        savedBody = request.data;
        request.success({
          statusCode: 200,
          data: { data: { ...baseUser, nickname: '陈同学改', avatarKey: page.data.avatarKey } },
        });
        return;
      }
      throw new Error(`Unexpected request ${request.method} ${request.url}`);
    };
    page.onNicknameInput({ detail: { value: '陈同学改' } });
    await page.onSaveTap();

    expect(savedBody).toEqual({ nickname: '陈同学改' });
    expect(page.data).toMatchObject({
      saving: false,
      nickname: '陈同学改',
      usingCustomAvatar: true,
      feedback: '个人资料已保存',
      feedbackKind: 'success',
    });
  });

  it('surfaces upload errors without changing the current avatar', async () => {
    const page = createPage();
    await page.onShow();
    uploadReply = (options) => {
      options.success({
        statusCode: 422,
        data: JSON.stringify({
          error: { code: 'UNSUPPORTED_AVATAR_IMAGE_TYPE', message: '仅支持 JPG、PNG 或 WebP 格式的图片' },
        }),
      });
    };

    await page.onChooseAvatarTap();

    expect(page.data).toMatchObject({
      uploading: false,
      avatarKey: 'avatar_leaf',
      avatarPreview: '/assets/avatars/avatar_leaf.png',
      presetKey: 'avatar_leaf',
      usingCustomAvatar: false,
      feedbackKind: 'error',
    });
    expect(page.data.feedback).toContain('仅支持 JPG、PNG 或 WebP 格式的图片');
  });

  it('routes to login without a stale upload error when the active session expires', async () => {
    const page = createPage();
    await page.onShow();
    let pending: UploadOptions | null = null;
    uploadReply = (options) => {
      pending = options;
    };

    const uploading = page.onChooseAvatarTap();
    await vi.waitFor(() => expect(pending).not.toBeNull());
    (pending as UploadOptions | null)?.success({
      statusCode: 401,
      data: JSON.stringify({ error: { code: 'AUTH_INVALID_SESSION', message: '登录状态已失效' } }),
    });
    await uploading;

    expect(storage.has('shuxiang.session.token')).toBe(false);
    expect(navigation).toEqual(['reLaunch:/pages/index/index']);
    expect(page.data.uploading).toBe(false);
    expect(page.data.feedback).toBe('');
    expect(page.data.feedbackKind).toBe('');
  });

  it('ignores preset selection while an avatar upload is in flight', async () => {
    const page = createPage();
    await page.onShow();
    let pendingUpload: UploadOptions | null = null;
    uploadReply = (options) => {
      pendingUpload = options;
    };

    const uploading = page.onChooseAvatarTap();
    await vi.waitFor(() => expect(pendingUpload).not.toBeNull());
    page.onAvatarTap({ currentTarget: { dataset: { key: 'avatar_sun' } } });
    expect(page.data).toMatchObject({
      uploading: true,
      presetKey: 'avatar_leaf',
      usingCustomAvatar: false,
    });

    (pendingUpload as UploadOptions | null)?.success({
      statusCode: 200,
      data: JSON.stringify({
        data: { ...baseUser, avatarKey: '/uploads/avatars/buyer-1/11111111-1111-4111-8111-111111111111.jpg' },
      }),
    });
    await uploading;
    expect(page.data).toMatchObject({
      uploading: false,
      presetKey: '',
      usingCustomAvatar: true,
      feedback: '头像已更新',
    });
  });

  it('ignores preset selection while profile changes are being saved', async () => {
    const page = createPage();
    await page.onShow();
    page.onAvatarTap({ currentTarget: { dataset: { key: 'avatar_sun' } } });
    const putRequests: RequestOptions[] = [];
    reply = (request) => {
      if (request.method === 'PUT' && request.url.endsWith('/me')) {
        putRequests.push(request);
        return;
      }
      throw new Error(`Unexpected request ${request.method} ${request.url}`);
    };

    const saving = page.onSaveTap();
    await vi.waitFor(() => expect(putRequests).toHaveLength(1));
    page.onAvatarTap({ currentTarget: { dataset: { key: 'avatar_leaf' } } });
    expect(page.data.presetKey).toBe('avatar_sun');

    putRequests[0].success({
      statusCode: 200,
      data: { data: { ...baseUser, avatarKey: 'avatar_sun' } },
    });
    await saving;
    expect(page.data).toMatchObject({ presetKey: 'avatar_sun', usingCustomAvatar: false, saving: false });
  });

  it('ignores a cancelled image picker', async () => {
    chosenPaths = [];
    const page = createPage();
    await page.onShow();

    await page.onChooseAvatarTap();

    expect(uploads).toHaveLength(0);
    expect(page.data.uploading).toBe(false);
    expect(page.data.avatarKey).toBe('avatar_leaf');
  });

  it('saves a newly selected preset avatar with the nickname', async () => {
    const page = createPage();
    await page.onShow();
    page.onAvatarTap({ currentTarget: { dataset: { key: 'avatar_sun' } } });
    expect(page.data).toMatchObject({
      presetKey: 'avatar_sun',
      avatarPreview: '/assets/avatars/avatar_sun.png',
      usingCustomAvatar: false,
    });

    let savedBody: Record<string, unknown> | undefined;
    reply = (request) => {
      if (request.method === 'PUT' && request.url.endsWith('/me')) {
        savedBody = request.data;
        request.success({ statusCode: 200, data: { data: { ...baseUser, avatarKey: 'avatar_sun' } } });
        return;
      }
      throw new Error(`Unexpected request ${request.method} ${request.url}`);
    };
    await page.onSaveTap();

    expect(savedBody).toEqual({ nickname: '陈同学', avatarKey: 'avatar_sun' });
    expect(page.data).toMatchObject({
      saving: false,
      avatarKey: 'avatar_sun',
      presetKey: 'avatar_sun',
      usingCustomAvatar: false,
      feedback: '个人资料已保存',
    });
  });
});

function requestReply(): void {
  reply = (request) => {
    if (request.url.endsWith('/me') && (!request.method || request.method === 'GET')) {
      request.success({ statusCode: 200, data: { data: baseUser } });
      return;
    }
    throw new Error(`Unexpected request ${request.method} ${request.url}`);
  };
}
