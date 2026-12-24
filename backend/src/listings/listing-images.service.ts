import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

export const MAX_LISTING_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_LISTING_IMAGES = 4;

export interface UploadedImageFile {
  buffer: Buffer;
  size: number;
  mimetype?: string;
  originalname?: string;
}

type ImageExtension = 'jpg' | 'png' | 'webp';

const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

function detectImageExtension(buffer: Buffer): ImageExtension | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/**
 * 卖家实拍图本地存储：文件落在 `UPLOAD_DIR/listings/<sellerId>/<uuid>.<ext>`，
 * 对外通过 `/uploads/...` 静态路径访问；imageKey 带卖家目录前缀，便于校验归属。
 */
@Injectable()
export class ListingImagesService {
  private readonly uploadRoot = resolve(process.env.UPLOAD_DIR ?? 'uploads');

  get root(): string {
    return this.uploadRoot;
  }

  saveListingImage(sellerId: string, file?: UploadedImageFile): { imageKey: string } {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException({
        code: 'LISTING_IMAGE_REQUIRED',
        message: '请选择要上传的书籍实拍图',
      });
    }
    if (file.buffer.length > MAX_LISTING_IMAGE_BYTES) {
      throw new PayloadTooLargeException({
        code: 'LISTING_IMAGE_TOO_LARGE',
        message: '单张图片不能超过 5MB，请压缩后重试',
      });
    }
    const extension = detectImageExtension(file.buffer);
    if (!extension) {
      throw new UnprocessableEntityException({
        code: 'UNSUPPORTED_LISTING_IMAGE_TYPE',
        message: '仅支持 JPG、PNG 或 WebP 格式的图片',
      });
    }
    const fileName = `${randomUUID()}.${extension}`;
    const directory = resolve(this.uploadRoot, 'listings', sellerId);
    mkdirSync(directory, { recursive: true });
    writeFileSync(resolve(directory, fileName), file.buffer);
    return { imageKey: `/uploads/listings/${sellerId}/${fileName}` };
  }

  /** Validates that every image key belongs to this seller and still exists on disk. */
  assertOwnedImageKeys(sellerId: string, imageKeys: readonly string[]): void {
    if (!Array.isArray(imageKeys) || imageKeys.length === 0) {
      throw new UnprocessableEntityException({
        code: 'LISTING_IMAGES_REQUIRED',
        message: '请至少上传 1 张书籍实拍图',
      });
    }
    if (imageKeys.length > MAX_LISTING_IMAGES) {
      throw new BadRequestException({
        code: 'TOO_MANY_LISTING_IMAGES',
        message: `最多上传 ${MAX_LISTING_IMAGES} 张实拍图`,
      });
    }
    const escapedSellerId = sellerId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const keyPattern = new RegExp(
      `^/uploads/listings/${escapedSellerId}/${UUID_PATTERN}\\.(jpg|png|webp)$`,
    );
    for (const key of imageKeys) {
      if (typeof key !== 'string' || !keyPattern.test(key)) {
        throw new UnprocessableEntityException({
          code: 'LISTING_IMAGE_INVALID',
          message: '实拍图无效或不属于当前账号，请重新上传',
        });
      }
      const filePath = this.resolveKeyPath(key);
      if (!filePath || !existsSync(filePath) || !statSync(filePath).isFile()) {
        throw new UnprocessableEntityException({
          code: 'LISTING_IMAGE_INVALID',
          message: '实拍图不存在或已失效，请重新上传',
        });
      }
    }
  }

  private resolveKeyPath(imageKey: string): string | null {
    if (!imageKey.startsWith('/uploads/')) {
      return null;
    }
    const relative = imageKey.slice('/uploads/'.length);
    const absolute = resolve(this.uploadRoot, relative);
    if (absolute !== this.uploadRoot && !absolute.startsWith(`${this.uploadRoot}${sep}`)) {
      return null;
    }
    return absolute;
  }
}
