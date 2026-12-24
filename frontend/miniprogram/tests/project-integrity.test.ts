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
        'pages/search/index',
        'pages/chat/index',
        'pages/publish/index',
        'pages/messages/index',
        'pages/profile/index',
        'pages/detail/index',
        'pages/booking/index',
        'pages/reservations/index',
        'pages/reservation-detail/index',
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
      'assets/covers/real_gaoshu.jpg',
      'assets/covers/real_gailv.jpg',
      'assets/covers/real_xianxing.jpg',
      'assets/covers/real_kaoyan.jpg',
      'assets/covers/real_cet4.jpg',
      'assets/covers/real_huozhe.jpg',
      'assets/covers/real_bainian.jpg',
      'assets/covers/real_hanyu.jpg',
      'assets/covers/real_niujin.jpg',
      'assets/covers/real_wuli.jpg',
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

  it('wires chat avatars, controllable scroll-view following and generic reservation snapshot copy', () => {
    const wxml = readFileSync(join(root, 'pages', 'chat', 'index.wxml'), 'utf8');
    const wxss = readFileSync(join(root, 'pages', 'chat', 'index.wxss'), 'utf8');

    expect(wxml).toContain('<scroll-view');
    expect(wxml).toContain('scroll-y');
    expect(wxml).toContain('scroll-into-view="{{scrollIntoView}}"');
    expect(wxml).toContain('bindscroll="onMessageScroll"');
    expect(wxml.match(/id="msg-\{\{item\.id\}\}"/g)).toHaveLength(2);
    expect(wxml).toContain('class="message-avatar');
    expect(wxml).toContain('src="{{item.avatar}}"');
    expect(wxml).toContain('class="message-time"');
    expect(wxml).toContain(
      '本卡片为提交时快照，当前状态以顶部书目状态与我的预约为准，不可编辑或删除',
    );
    expect(wxml).not.toContain('预约创建与处理将在 M4 接入');
    expect(wxml).not.toContain('chat-bottom-space');
    expect(wxss).not.toContain('.chat-bottom-space');
    expect(wxss).not.toMatch(/\.composer-shell\s*\{[^}]*position:\s*fixed/s);
  });

  it('splits search result titles into safe prefix/highlight/suffix text nodes', () => {
    const wxml = readFileSync(join(root, 'pages', 'search', 'index.wxml'), 'utf8');
    const wxss = readFileSync(join(root, 'pages', 'search', 'index.wxss'), 'utf8');

    expect(wxml).toContain('wx:if="{{item.titleHighlight}}"');
    expect(wxml).toContain('{{item.titleHighlight.prefix}}');
    expect(wxml).toContain('{{item.titleHighlight.match}}');
    expect(wxml).toContain('{{item.titleHighlight.suffix}}');
    expect(wxml).toContain('class="title-hit"');
    expect(wxml).not.toContain('rich-text');
    expect(wxss).toContain('.title-hit');
  });

  it('renders the recent-search initial state with an empty hint and conditionally hides clear', () => {
    const wxml = readFileSync(join(root, 'pages', 'search', 'index.wxml'), 'utf8');
    const wxss = readFileSync(join(root, 'pages', 'search', 'index.wxss'), 'utf8');

    expect(wxml).toContain('class="history-head"');
    expect(wxml).toContain('<text class="history-title">最近搜索</text>');
    expect(wxml).toContain('输入书名关键词开始找书');
    expect(wxml).toMatch(
      /<text class="history-clear" wx:if="\{\{history\.length > 0\}\}" bindtap="onClearHistoryTap">清空<\/text>/,
    );
    expect(wxml).toContain('autofocus');
    expect(wxml).not.toContain('热搜');
    expect(wxss).toContain('.history-chip');
    expect(wxss).toContain('.search-empty-initial');
  });

  it('renders reject/cancel explanations in a fully wrapped in-page dialog instead of editable native showModal', () => {
    for (const page of ['reservations', 'reservation-detail']) {
      const wxml = readFileSync(join(root, 'pages', page, 'index.wxml'), 'utf8');
      const wxss = readFileSync(join(root, 'pages', page, 'index.wxss'), 'utf8');
      const source = readFileSync(join(root, 'pages', page, 'index.ts'), 'utf8');
      expect(wxml).toContain('class="reason-dialog-mask"');
      expect(wxml).toContain('class="reason-dialog-message">{{dialogMessage}}</view>');
      expect(wxml).toContain('class="reason-dialog-input"');
      expect(wxml).toContain('bindinput="onDialogReasonInput"');
      expect(wxml).toContain('bindtap="onDialogConfirmTap"');
      expect(wxml).toContain('bindtap="onDialogCancelTap"');
      expect(wxss).toContain('.reason-dialog-message');
      expect(wxss).toMatch(/\.reason-dialog-message\s*\{[^}]*white-space:\s*normal/s);
      expect(wxss).toMatch(/\.reason-dialog-message\s*\{[^}]*overflow:\s*visible/s);
      expect(source).not.toContain('editable: true');
    }
  });
});
