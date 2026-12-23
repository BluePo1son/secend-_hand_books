import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'miniprogram');

function appJson(): {
  pages: string[];
  tabBar: { list: Array<{ pagePath: string; iconPath: string; selectedIconPath: string }> };
} {
  return JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')) as {
    pages: string[];
    tabBar: { list: Array<{ pagePath: string; iconPath: string; selectedIconPath: string }> };
  };
}

describe('native miniprogram project integrity', () => {
  it('registers every page with its ts/wxml/wxss/json files present', () => {
    const app = appJson();
    expect(app.pages).toEqual(
      expect.arrayContaining([
        'pages/index/index',
        'pages/verification/index',
        'pages/home/index',
        'pages/publish/index',
        'pages/messages/index',
        'pages/profile/index',
        'pages/detail/index',
        'pages/listing-edit/index',
        'pages/my-listings/index',
        'pages/placeholder/index',
      ]),
    );
    for (const page of app.pages) {
      for (const extension of ['ts', 'wxml', 'wxss', 'json']) {
        expect(existsSync(join(root, `${page}.${extension}`)), `${page}.${extension}`).toBe(true);
      }
    }
  });

  it('has all four tab pages and local icons for each tab state', () => {
    const app = appJson();
    expect(app.tabBar.list.map((item) => item.pagePath)).toEqual([
      'pages/home/index',
      'pages/publish/index',
      'pages/messages/index',
      'pages/profile/index',
    ]);
    for (const tab of app.tabBar.list) {
      expect(app.pages).toContain(tab.pagePath);
      expect(existsSync(join(root, tab.iconPath)), tab.iconPath).toBe(true);
      expect(existsSync(join(root, tab.selectedIconPath)), tab.selectedIconPath).toBe(true);
    }
  });

  it('ships local category covers, preset avatars and five condition icons without remote URLs', () => {
    const assets = [
      'assets/covers/cover_textbook.png',
      'assets/covers/cover_exam_prep.png',
      'assets/covers/cover_literature.png',
      'assets/covers/cover_reference.png',
      'assets/avatars/avatar_default.png',
      'assets/avatars/avatar_leaf.png',
      'assets/avatars/avatar_sun.png',
      'assets/conditions/brand_new.png',
      'assets/conditions/like_new_90.png',
      'assets/conditions/like_new_80.png',
      'assets/conditions/good_70.png',
      'assets/conditions/fair_60_or_below.png',
    ];
    for (const asset of assets) {
      expect(existsSync(join(root, asset)), asset).toBe(true);
    }
    const formatSource = readFileSync(join(root, 'utils', 'format.ts'), 'utf8');
    expect(formatSource).not.toMatch(/https?:\/\//);
  });
});
