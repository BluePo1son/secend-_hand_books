// Backfills placeholder seller photos for existing listings that have no real uploaded images.
// Usage: npm run listings:backfill-images  (or inside Docker: node -r ts-node/register/transpile-only prisma/backfill-listing-images.ts)
import { existsSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import {
  backfillMissingListingImages,
  getUploadRoot,
} from './seed-listing-images';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const updated = await backfillMissingListingImages(prisma);
  console.log(`Backfilled placeholder seller images for ${updated} listing(s) -> ${getUploadRoot()}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
