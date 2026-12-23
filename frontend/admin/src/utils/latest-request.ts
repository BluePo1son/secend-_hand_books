export interface LatestRequestCoordinator {
  begin(): number;
  invalidate(): void;
  isCurrent(token: number): boolean;
}

/**
 * Prevents an older GET response from overwriting newer state after a filter switch,
 * refresh, or successful write. Each page owns one coordinator instance.
 */
export function createLatestRequestCoordinator(): LatestRequestCoordinator {
  let generation = 0;
  return {
    begin(): number {
      generation += 1;
      return generation;
    },
    invalidate(): void {
      generation += 1;
    },
    isCurrent(token: number): boolean {
      return token === generation;
    },
  };
}
