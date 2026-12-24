import { describe, expect, it } from 'vitest';
import {
  resolveListingCoverWithFallback,
  resolveListingImageKeys,
  resolveListingImageUrl,
  resolveListingImageUrls,
} from '../miniprogram/utils/listing-image';

describe('listing image helpers', () => {
  it('resolves relative upload keys against the asset base url', () => {
    expect(resolveListingImageUrl('/uploads/listings/u1/a.jpg')).toBe(
      'http://127.0.0.1:3000/uploads/listings/u1/a.jpg',
    );
    expect(resolveListingImageUrl('https://cdn.test/a.jpg')).toBe('https://cdn.test/a.jpg');
    expect(resolveListingImageUrl('uploads/listings/u1/a.jpg')).toBe(
      'http://127.0.0.1:3000/uploads/listings/u1/a.jpg',
    );
    expect(resolveListingImageUrl('')).toBe('');
    expect(resolveListingImageUrl(null)).toBe('');
  });

  it('prefers imageKeys and falls back to the seller cover for legacy payloads', () => {
    expect(
      resolveListingImageKeys({
        imageKeys: ['/uploads/listings/u1/a.jpg', '', '/uploads/listings/u1/b.jpg'],
        coverSource: 'SELLER',
        coverImageKey: '/uploads/listings/u1/a.jpg',
      }),
    ).toEqual(['/uploads/listings/u1/a.jpg', '/uploads/listings/u1/b.jpg']);

    expect(
      resolveListingImageKeys({
        imageKeys: [],
        coverSource: 'SELLER',
        coverImageKey: '/uploads/listings/u1/a.jpg',
      }),
    ).toEqual(['/uploads/listings/u1/a.jpg']);

    expect(
      resolveListingImageKeys({ imageKeys: [], coverSource: 'PLATFORM', coverImageKey: null }),
    ).toEqual([]);
  });

  it('builds full image url lists and falls back to platform cover when empty', () => {
    expect(
      resolveListingImageUrls({
        imageKeys: ['/uploads/listings/u1/a.jpg', '/uploads/listings/u1/b.jpg'],
        coverSource: 'SELLER',
      }),
    ).toEqual([
      'http://127.0.0.1:3000/uploads/listings/u1/a.jpg',
      'http://127.0.0.1:3000/uploads/listings/u1/b.jpg',
    ]);
    expect(
      resolveListingCoverWithFallback({ imageKeys: ['/uploads/listings/u1/a.jpg'] }, '/assets/covers/real_gaoshu.jpg'),
    ).toBe('http://127.0.0.1:3000/uploads/listings/u1/a.jpg');
    expect(resolveListingCoverWithFallback({ imageKeys: [] }, '/assets/covers/real_gaoshu.jpg')).toBe(
      '/assets/covers/real_gaoshu.jpg',
    );
  });
});
