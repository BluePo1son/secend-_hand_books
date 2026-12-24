import { describe, expect, it } from 'vitest';
import {
  getAvatarAsset,
  isPresetAvatarKey,
  isUploadedAvatarKey,
} from '../miniprogram/utils/format';

describe('avatar asset resolution', () => {
  it('keeps the three preset avatars on local bundled assets', () => {
    expect(getAvatarAsset('avatar_default')).toBe('/assets/avatars/avatar_default.png');
    expect(getAvatarAsset('avatar_leaf')).toBe('/assets/avatars/avatar_leaf.png');
    expect(getAvatarAsset('avatar_sun')).toBe('/assets/avatars/avatar_sun.png');
    expect(isPresetAvatarKey('avatar_leaf')).toBe(true);
    expect(isUploadedAvatarKey('avatar_leaf')).toBe(false);
  });

  it('resolves uploaded avatar keys against the backend asset origin', () => {
    const key = '/uploads/avatars/user-1/11111111-1111-4111-8111-111111111111.jpg';
    expect(getAvatarAsset(key)).toBe(`http://127.0.0.1:3000${key}`);
    expect(isUploadedAvatarKey(key)).toBe(true);
    expect(isPresetAvatarKey(key)).toBe(false);
  });

  it('falls back to the default avatar for unknown keys', () => {
    expect(getAvatarAsset('')).toBe('/assets/avatars/avatar_default.png');
    expect(getAvatarAsset('avatar_unknown')).toBe('/assets/avatars/avatar_default.png');
  });
});
