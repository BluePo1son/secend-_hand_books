import { API_BASE_URL } from '../config';
import { ApiError, SESSION_TOKEN_KEY, type PublicUser } from './api-client';
import { runtimeStorage } from './runtime';
import { clearSessionState, LOGIN_ROUTE } from '../state/session';

export interface UploadListingImageResult {
  imageKey: string;
}

/** 从相册或相机选择实拍图，返回临时文件路径列表；取消或失败返回空数组。 */
export function chooseListingImagePaths(count: number): Promise<string[]> {
  return new Promise((resolve) => {
    const safeCount = Math.max(1, Math.min(9, Math.trunc(count)));
    const chooseMedia = wx.chooseMedia;
    if (typeof chooseMedia === 'function') {
      chooseMedia({
        count: safeCount,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success(result) {
          const paths = (result.tempFiles ?? [])
            .map((file) => file.tempFilePath)
            .filter((path): path is string => typeof path === 'string' && path.length > 0);
          resolve(paths);
        },
        fail() {
          resolve([]);
        },
      });
      return;
    }
    if (typeof wx.chooseImage === 'function') {
      wx.chooseImage({
        count: safeCount,
        sizeType: ['compressed'],
        sourceType: ['album', 'camera'],
        success(result) {
          const paths = (result.tempFilePaths ?? []).filter(
            (path): path is string => typeof path === 'string' && path.length > 0,
          );
          resolve(paths);
        },
        fail() {
          resolve([]);
        },
      });
      return;
    }
    resolve([]);
  });
}

interface UploadResponseEnvelope<T> {
  data?: T;
  error?: { code?: string; message?: string; requestId?: string; details?: unknown };
}

/** 统一封装 multipart 图片上传（字段名 file），保留 401 清会话与错误透传语义。 */
function uploadImageFile<T>(url: string, filePath: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const token = runtimeStorage.get(SESSION_TOKEN_KEY);
    if (!token) {
      reject(new ApiError('请先登录', 401, 'AUTH_REQUIRED'));
      return;
    }
    if (typeof wx.uploadFile !== 'function') {
      reject(new ApiError('当前微信版本不支持图片上传，请升级微信后重试', 0, 'UPLOAD_UNAVAILABLE'));
      return;
    }
    wx.uploadFile({
      url,
      filePath,
      name: 'file',
      header: { Authorization: `Bearer ${token}` },
      success(response) {
        let envelope: UploadResponseEnvelope<T> = {};
        try {
          envelope =
            typeof response.data === 'string'
              ? (JSON.parse(response.data) as UploadResponseEnvelope<T>)
              : ((response.data as UploadResponseEnvelope<T> | undefined) ?? {});
        } catch {
          envelope = {};
        }
        if (response.statusCode >= 200 && response.statusCode < 300) {
          if (envelope.data !== undefined && envelope.data !== null) {
            resolve(envelope.data);
            return;
          }
          reject(new ApiError('图片上传失败，请重试', response.statusCode, 'UPLOAD_FAILED'));
          return;
        }
        const code = envelope.error?.code ?? 'UPLOAD_FAILED';
        let tokenInvalidated = false;
        if (
          response.statusCode === 401 &&
          (code === 'AUTH_INVALID_SESSION' || code === 'AUTH_REQUIRED') &&
          runtimeStorage.get(SESSION_TOKEN_KEY) === token
        ) {
          runtimeStorage.remove(SESSION_TOKEN_KEY);
          clearSessionState(true);
          wx.reLaunch({ url: LOGIN_ROUTE });
          tokenInvalidated = true;
        }
        reject(
          new ApiError(
            envelope.error?.message ?? '图片上传失败，请重试',
            response.statusCode,
            code,
            envelope.error?.requestId,
            envelope.error?.details,
            tokenInvalidated,
          ),
        );
      },
      fail() {
        reject(new ApiError('图片上传失败，请检查网络后重试', 0, 'NETWORK_ERROR'));
      },
    });
  });
}

/** 调用 POST /listings/images 上传单张卖家实拍图，返回后端 imageKey。 */
export async function uploadListingImage(filePath: string): Promise<UploadListingImageResult> {
  const data = await uploadImageFile<Partial<UploadListingImageResult>>(
    `${API_BASE_URL}/listings/images`,
    filePath,
  );
  if (typeof data.imageKey !== 'string' || !data.imageKey) {
    throw new ApiError('图片上传失败，请重试', 200, 'UPLOAD_FAILED');
  }
  return { imageKey: data.imageKey };
}

/** 调用 POST /me/avatar 上传自定义头像，成功后返回最新公开资料（含新 avatarKey）。 */
export async function uploadAvatar(filePath: string): Promise<PublicUser> {
  const data = await uploadImageFile<PublicUser>(`${API_BASE_URL}/me/avatar`, filePath);
  if (typeof data.avatarKey !== 'string' || !data.avatarKey) {
    throw new ApiError('头像上传失败，请重试', 200, 'UPLOAD_FAILED');
  }
  return data;
}
