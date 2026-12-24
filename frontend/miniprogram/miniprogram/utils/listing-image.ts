import { ASSET_BASE_URL } from '../config';

export interface ListingImageCarrier {
  imageKeys?: string[] | null;
  coverSource?: 'PLATFORM' | 'SELLER' | string | null;
  coverImageKey?: string | null;
}

/** 把后端返回的相对 imageKey（/uploads/...）转换为可访问的完整地址。 */
export function resolveListingImageUrl(imageKey?: string | null): string {
  const key = typeof imageKey === 'string' ? imageKey.trim() : '';
  if (!key) {
    return '';
  }
  if (key.startsWith('/uploads/')) {
    return `${ASSET_BASE_URL}${key}`;
  }
  if (key.startsWith('http://') || key.startsWith('https://')) {
    return key;
  }
  return `${ASSET_BASE_URL}/${key.replace(/^\/+/, '')}`;
}

/** 读取书目实拍图 key 列表；历史平台封面书目可能为空数组。 */
export function resolveListingImageKeys(listing: ListingImageCarrier): string[] {
  const keys = Array.isArray(listing.imageKeys)
    ? listing.imageKeys.filter((key): key is string => typeof key === 'string' && key.length > 0)
    : [];
  if (keys.length > 0) {
    return keys;
  }
  return listing.coverSource === 'SELLER' && listing.coverImageKey ? [listing.coverImageKey] : [];
}

export function resolveListingImageUrls(listing: ListingImageCarrier): string[] {
  return resolveListingImageKeys(listing)
    .map((key) => resolveListingImageUrl(key))
    .filter(Boolean);
}

/**
 * 列表/会话/预约卡片的封面：优先卖家实拍图，历史或未上传成功时回退平台真实书封。
 */
export function resolveListingCoverWithFallback(
  listing: ListingImageCarrier,
  fallbackCover: string,
): string {
  const [first] = resolveListingImageUrls(listing);
  return first || fallbackCover;
}
