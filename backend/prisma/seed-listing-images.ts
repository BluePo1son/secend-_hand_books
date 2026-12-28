import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ListingCategory, PrismaClient } from '@prisma/client';

const ASSET_DIR = resolve(__dirname, 'seed-assets', 'listings');

/** 演示/历史书目缺少卖家实拍图时使用的占位实拍图（按书名优先、分类兜底）。 */
const TITLE_ASSETS: ReadonlyArray<readonly [string, string]> = [
  ['高等数学', 'real_gaoshu.jpg'],
  ['概率论与数理统计', 'real_gailv.jpg'],
  ['线性代数', 'real_xianxing.jpg'],
  ['考研英语', 'real_kaoyan.jpg'],
  ['大学英语四级', 'real_cet4.jpg'],
  ['活着', 'real_huozhe.jpg'],
  ['百年孤独', 'real_bainian.jpg'],
  ['现代汉语词典', 'real_hanyu.jpg'],
  ['牛津高阶', 'real_niujin.jpg'],
  ['大学物理', 'real_wuli.jpg'],
];

const CATEGORY_ASSETS: Record<ListingCategory, string> = {
  TEXTBOOK: 'real_gaoshu.jpg',
  EXAM_PREP: 'real_kaoyan.jpg',
  LITERATURE: 'real_huozhe.jpg',
  REFERENCE: 'real_niujin.jpg',
};

export function resolvePlaceholderListingAsset(title: string, category: string): string {
  const normalized = String(title ?? '').replace(/\s+/g, '');
  const matched = TITLE_ASSETS.find(([keyword]) => normalized.includes(keyword));
  if (matched) {
    return matched[1];
  }
  return CATEGORY_ASSETS[category as ListingCategory] ?? CATEGORY_ASSETS.TEXTBOOK;
}

export function getUploadRoot(): string {
  return resolve(process.env.UPLOAD_DIR ?? 'uploads');
}

/**
 * 将占位实拍图复制到 UPLOAD_DIR/listings/<sellerId>/<fileName>，
 * 返回与上传接口一致的公开 imageKey（/uploads/listings/<sellerId>/<fileName>）。
 */
export function placePlaceholderListingImage(
  sellerId: string,
  assetFile: string,
  fileName: string,
): string {
  const source = resolve(ASSET_DIR, assetFile);
  if (!existsSync(source)) {
    throw new Error(`Missing listing placeholder asset: ${source}`);
  }
  const directory = resolve(getUploadRoot(), 'listings', sellerId);
  mkdirSync(directory, { recursive: true });
  copyFileSync(source, resolve(directory, fileName));
  return `/uploads/listings/${sellerId}/${fileName}`;
}

/**
 * 为尚无实拍图的存量书目补齐占位实拍图并写入 coverSource=SELLER/coverImageKey/imageKeys。
 * 幂等：已有至少 1 张实拍图（imageKeys 非空）的书目不会被覆盖。
 */
export async function backfillMissingListingImages(prisma: PrismaClient): Promise<number> {
  const rows = await prisma.$queryRaw<
    Array<{ id: string; sellerId: string; title: string; category: string }>
  >`
    SELECT id::text AS "id", seller_id::text AS "sellerId", title, category::text AS "category"
    FROM listings
    WHERE image_keys IS NULL OR jsonb_array_length(COALESCE(image_keys, '[]'::jsonb)) = 0
    ORDER BY created_at ASC
  `;
  let updated = 0;
  for (const row of rows) {
    const assetFile = resolvePlaceholderListingAsset(row.title, row.category);
    const imageKey = placePlaceholderListingImage(row.sellerId, assetFile, `backfill-${row.id}.jpg`);
    const result = await prisma.listing.updateMany({
      where: { id: row.id, imageKeys: { equals: [] } },
      data: { imageKeys: [imageKey], coverImageKey: imageKey, coverSource: 'SELLER' },
    });
    updated += result.count;
  }
  return updated;
}
