import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { detectImageExtension, type UploadedImageFile } from '../common/image-upload.util';

export const MAX_AVATAR_IMAGE_BYTES = 5 * 1024 * 1024;
export const AVATAR_KEY_PREFIX = '/uploads/avatars/';

/**
 * 用户自定义头像本地存储：文件落在 `UPLOAD_DIR/avatars/<userId>/<uuid>.<ext>`，
 * 对外通过 `/uploads/avatars/...` 静态路径访问；头像 key 只由本服务生成，PUT /me 不接受任意路径。
 */
@Injectable()
export class AvatarImagesService {
  private readonly uploadRoot = resolve(process.env.UPLOAD_DIR ?? 'uploads');

  saveAvatar(userId: string, file?: UploadedImageFile): { avatarKey: string } {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: 'AVATAR_IMAGE_REQUIRED',
        message: '请选择要上传的头像图片',
      });
    }
    if (file.buffer.length > MAX_AVATAR_IMAGE_BYTES) {
      throw new PayloadTooLargeException({
        code: 'AVATAR_IMAGE_TOO_LARGE',
        message: '头像图片不能超过 5MB，请压缩后重试',
      });
    }
    const extension = detectImageExtension(file.buffer);
    if (!extension) {
      throw new UnprocessableEntityException({
        code: 'UNSUPPORTED_AVATAR_IMAGE_TYPE',
        message: '仅支持 JPG、PNG 或 WebP 格式的图片',
      });
    }
    const fileName = `${randomUUID()}.${extension}`;
    const directory = resolve(this.uploadRoot, 'avatars', userId);
    mkdirSync(directory, { recursive: true });
    writeFileSync(resolve(directory, fileName), file.buffer);
    return { avatarKey: `${AVATAR_KEY_PREFIX}${userId}/${fileName}` };
  }

  /** Removes a previously uploaded avatar file on replacement; presets and unsafe paths are ignored. */
  removeUploadedAvatar(avatarKey?: string | null): void {
    if (!avatarKey || !avatarKey.startsWith(AVATAR_KEY_PREFIX)) {
      return;
    }
    const avatarsRoot = resolve(this.uploadRoot, 'avatars');
    const absolute = resolve(this.uploadRoot, avatarKey.slice('/uploads/'.length));
    if (absolute === avatarsRoot || !absolute.startsWith(`${avatarsRoot}${sep}`)) {
      return;
    }
    try {
      if (existsSync(absolute) && statSync(absolute).isFile()) {
        unlinkSync(absolute);
      }
    } catch {
      // Best-effort cleanup: a leftover file must never fail the profile update.
    }
  }
}
