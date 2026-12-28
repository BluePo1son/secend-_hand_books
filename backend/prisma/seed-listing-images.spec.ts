import type { PrismaClient } from '@prisma/client';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backfillMissingListingImages } from './seed-listing-images';

describe('backfillMissingListingImages', () => {
  const listingId = '11111111-1111-4111-8111-111111111111';
  const sellerId = '22222222-2222-4222-8222-222222222222';
  const realKey = `/uploads/listings/${sellerId}/33333333-3333-4333-8333-333333333333.jpg`;
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'shuxiang-backfill-'));
    process.env.UPLOAD_DIR = root;
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('does not overwrite real photos saved after the candidate query', async () => {
    const currentKeys = [realKey];
    const updateMany = jest.fn(async () => {
      if (currentKeys.length > 0) return { count: 0 };
      return { count: 1 };
    });
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([
        { id: listingId, sellerId, title: '高等数学', category: 'TEXTBOOK' },
      ]),
      listing: {
        updateMany,
        update: jest.fn(),
      },
    } as unknown as PrismaClient;

    const updated = await backfillMissingListingImages(prisma);

    expect(updated).toBe(0);
    expect(currentKeys).toEqual([realKey]);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: listingId, imageKeys: { equals: [] } },
      }),
    );
  });
});
