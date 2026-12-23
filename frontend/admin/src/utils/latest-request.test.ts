import { describe, expect, it } from 'vitest';
import { createLatestRequestCoordinator } from './latest-request';

describe('latest request coordinator for admin pages', () => {
  it('marks an older GET as stale as soon as a newer request starts', () => {
    const coordinator = createLatestRequestCoordinator();
    const firstGet = coordinator.begin();
    expect(coordinator.isCurrent(firstGet)).toBe(true);

    const secondGet = coordinator.begin();
    expect(coordinator.isCurrent(firstGet)).toBe(false);
    expect(coordinator.isCurrent(secondGet)).toBe(true);
  });

  it('invalidates an in-flight refresh when a save/toggle/switch happens, so its old data cannot overwrite local state', () => {
    const coordinator = createLatestRequestCoordinator();
    const refreshStartedBeforeSave = coordinator.begin();
    expect(coordinator.isCurrent(refreshStartedBeforeSave)).toBe(true);

    // A write commits or the filter/location switches: local state becomes newer than this GET.
    coordinator.invalidate();
    expect(coordinator.isCurrent(refreshStartedBeforeSave)).toBe(false);

    // A GET started after the save is authoritative again.
    const freshGet = coordinator.begin();
    expect(coordinator.isCurrent(freshGet)).toBe(true);
    expect(coordinator.isCurrent(refreshStartedBeforeSave)).toBe(false);
  });
});
