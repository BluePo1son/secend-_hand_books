import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ListingImagesService } from './listing-images.service';

describe('ListingImagesService placeholder ownership', () => {
  const sellerId = '11111111-1111-4111-8111-111111111111';
  const fileId = '22222222-2222-4222-8222-222222222222';
  let root: string;
  let service: ListingImagesService;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'shuxiang-listing-images-'));
    process.env.UPLOAD_DIR = root;
    const directory = join(root, 'listings', sellerId);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, `${fileId}.jpg`), 'image');
    writeFileSync(join(directory, `seed-${fileId}.jpg`), 'image');
    writeFileSync(join(directory, `backfill-${fileId}.jpg`), 'image');
    service = new ListingImagesService();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('accepts uploaded, seed and backfill image keys owned by the seller', () => {
    for (const fileName of [`${fileId}.jpg`, `seed-${fileId}.jpg`, `backfill-${fileId}.jpg`]) {
      expect(() =>
        service.assertOwnedImageKeys(sellerId, [
          `/uploads/listings/${sellerId}/${fileName}`,
        ]),
      ).not.toThrow();
    }
  });
});
