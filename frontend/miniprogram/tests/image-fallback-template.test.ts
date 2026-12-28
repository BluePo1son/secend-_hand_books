import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(fileURLToPath(new URL('..', import.meta.url)), 'miniprogram');

function template(page: string, file = 'index.wxml'): string {
  return readFileSync(join(root, 'pages', page, file), 'utf8');
}

describe('runtime listing cover fallback templates', () => {
  it('binds image error handlers on every required listing cover', () => {
    expect(template('chat')).toContain('binderror="onListingCoverError"');
    expect(template('messages')).toMatch(/data-id="\{\{item\.id\}\}"\s+binderror="onListingCoverError"/);
    expect(template('reservations')).toMatch(/data-id="\{\{item\.id\}\}"\s+binderror="onListingCoverError"/);
    expect(template('my-listings')).toMatch(/data-id="\{\{item\.id\}\}"\s+binderror="onListingCoverError"/);
    expect(template('reservation-detail')).toContain('binderror="onListingCoverError"');
  });

  it('tracks each detail gallery image index and falls back when no real photo remains', () => {
    const detail = template('detail');
    expect(detail).toContain('wx:if="{{listing.images.length > 0}}"');
    expect(detail).toContain('wx:for-index="imageIndex"');
    expect(detail).toContain('data-index="{{imageIndex}}"');
    expect(detail).toContain('binderror="onGalleryImageError"');
    expect(detail).toContain('<book-cover');
  });
});
