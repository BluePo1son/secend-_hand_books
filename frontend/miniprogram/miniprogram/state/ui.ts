import type { ListingCategory } from '../services/api';

/** Session-only UI intents; never used as business data. */
export const browseState = {
  dirty: false,
};

export function markBrowseDirty(): void {
  browseState.dirty = true;
}

export function clearBrowseDirty(): void {
  browseState.dirty = false;
}

const publishIntentState: { presetCategory: ListingCategory | null } = {
  presetCategory: null,
};

export function setPublishPreset(category: ListingCategory): void {
  publishIntentState.presetCategory = category;
}

export function consumePublishPreset(): ListingCategory | null {
  const category = publishIntentState.presetCategory;
  publishIntentState.presetCategory = null;
  return category;
}
