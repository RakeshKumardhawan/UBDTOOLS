/**
 * Shared Request Optimization Utilities
 * - Exponential retry backoff
 * - In-flight request coalescing (prevents duplicate concurrent GETs)
 * - Short-TTL response memory cache
 */

export function computeExponentialBackoffMs(
  failureCount: number,
  baseMs: number = 10_000,
  maxMs: number = 300_000
): number {
  if (!Number.isFinite(failureCount) || failureCount <= 0) return 0;
  const safeBase = Math.max(100, Math.floor(baseMs));
  const safeMax = Math.max(safeBase, Math.floor(maxMs));
  const shift = Math.min(10, Math.floor(failureCount) - 1);
  return Math.min(safeMax, safeBase * Math.pow(2, shift));
}

export interface BackoffState {
  failures: number;
  untilMs: number;
}

export class BackoffTracker {
  private readonly state = new Map<string, BackoffState>();

  getState(key: string): BackoffState {
    return this.state.get(key) || { failures: 0, untilMs: 0 };
  }

  shouldBackoff(key: string, nowMs: number = Date.now()): boolean {
    const entry = this.state.get(key);
    if (!entry) return false;
    return nowMs < entry.untilMs;
  }

  getRemainingMs(key: string, nowMs: number = Date.now()): number {
    const entry = this.state.get(key);
    if (!entry) return 0;
    return Math.max(0, entry.untilMs - nowMs);
  }

  recordSuccess(key: string): void {
    this.state.delete(key);
  }

  recordFailure(
    key: string,
    baseMs: number = 10_000,
    maxMs: number = 300_000,
    nowMs: number = Date.now()
  ): number {
    const prev = this.state.get(key);
    const failures = (prev?.failures || 0) + 1;
    const waitMs = computeExponentialBackoffMs(failures, baseMs, maxMs);
    this.state.set(key, {
      failures,
      untilMs: nowMs + waitMs
    });
    return waitMs;
  }

  clearAll(): void {
    this.state.clear();
  }
}

const inFlightRequests = new Map<string, Promise<any>>();

export function coalesceInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing as Promise<T>;
  }
  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      if (inFlightRequests.get(key) === promise) {
        inFlightRequests.delete(key);
      }
    });
  inFlightRequests.set(key, promise);
  return promise;
}

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

export class ShortTtlCache<T = any> {
  private readonly store = new Map<string, CacheEntry<T>>();

  get(key: string, nowMs: number = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (nowMs >= entry.expiresAtMs) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number, nowMs: number = Date.now()): void {
    if (ttlMs <= 0) return;
    this.store.set(key, {
      value,
      expiresAtMs: nowMs + ttlMs
    });
  }

  invalidate(keyPrefix?: string): void {
    if (!keyPrefix) {
      this.store.clear();
      return;
    }
    for (const k of this.store.keys()) {
      if (k.startsWith(keyPrefix)) {
        this.store.delete(k);
      }
    }
  }
}
