"use client";

import { useSyncExternalStore } from "react";

export const DEFAULT_MAX_CONCURRENT = 2;
export const DEFAULT_MAX_PER_MINUTE = 12;

/**
 * 61.5s sliding window (60s + 1.5s network jitter safety buffer) so bursts
 * never exceed strict 12 req/minute server windows due to flight-time skew.
 */
const WINDOW_MS = 61_500;

/**
 * Brief settle delay after a streaming connection closes before opening the
 * next concurrent request on the same key, giving upstream proxies time to
 * decrement their active-connection counter.
 */
const POST_RELEASE_GAP_MS = 350;

export interface QueueAcquireOptions {
  bucketKey: string;
  maxConcurrent: number;
  maxPerMinute: number;
  /** Higher priority items (e.g. live debater turn = 1) run ahead of background judges (= 0). */
  priority?: number;
  signal?: AbortSignal;
  onQueued?: () => void;
  onActive?: () => void;
}

export interface SlotLease {
  release: () => void;
}

export interface QueueSnapshot {
  activeTotal: number;
  queuedTotal: number;
  /** Seconds until the next rate-limited slot opens (0 if not waiting on RPM/cooldown). */
  waitSeconds: number;
  /** True when at least one queued item is waiting specifically on RPM or 429 cooldown. */
  waitingOnQuota: boolean;
}

interface Waiter {
  priority: number;
  enqueuedAt: number;
  resolve: (lease: SlotLease) => void;
  reject: (err: Error) => void;
  cleanupAbort?: () => void;
  onActive?: () => void;
}

interface KeyBucket {
  key: string;
  maxConcurrent: number;
  maxPerMinute: number;
  active: number;
  timestamps: number[];
  cooldownUntil: number;
  lastReleaseAt: number;
  queue: Waiter[];
  timer: ReturnType<typeof setTimeout> | null;
}

const buckets = new Map<string, KeyBucket>();
const listeners = new Set<() => void>();
let ticker: ReturnType<typeof setInterval> | null = null;

let cachedSnapshot: QueueSnapshot = {
  activeTotal: 0,
  queuedTotal: 0,
  waitSeconds: 0,
  waitingOnQuota: false,
};

function pruneTimestamps(b: KeyBucket, now: number) {
  const cutoff = now - WINDOW_MS;
  while (b.timestamps.length > 0 && b.timestamps[0] <= cutoff) {
    b.timestamps.shift();
  }
}

/** Computes how many ms until `b` can start one more request (0 = can start right now, Infinity = blocked on active concurrency). */
function nextAvailableDelayMs(b: KeyBucket, now: number): number {
  pruneTimestamps(b, now);
  if (b.maxConcurrent > 0 && b.active >= b.maxConcurrent) {
    return Number.POSITIVE_INFINITY;
  }
  let waitUntil = b.cooldownUntil;
  if (b.maxConcurrent > 0 && b.lastReleaseAt > 0) {
    waitUntil = Math.max(waitUntil, b.lastReleaseAt + POST_RELEASE_GAP_MS);
  }
  if (b.maxPerMinute > 0 && b.timestamps.length >= b.maxPerMinute) {
    const oldest = b.timestamps[b.timestamps.length - b.maxPerMinute];
    waitUntil = Math.max(waitUntil, oldest + WINDOW_MS);
  }
  return Math.max(0, waitUntil - now);
}

function recomputeSnapshot() {
  const now = Date.now();
  let activeTotal = 0;
  let queuedTotal = 0;
  let minWaitMs = Number.POSITIVE_INFINITY;
  let waitingOnQuota = false;

  for (const b of buckets.values()) {
    pruneTimestamps(b, now);
    activeTotal += b.active;
    queuedTotal += b.queue.length;
    if (b.queue.length > 0) {
      const delay = nextAvailableDelayMs(b, now);
      if (Number.isFinite(delay) && delay > 400) {
        waitingOnQuota = true;
        minWaitMs = Math.min(minWaitMs, delay);
      } else if (!Number.isFinite(delay) && b.cooldownUntil > now) {
        waitingOnQuota = true;
        minWaitMs = Math.min(minWaitMs, b.cooldownUntil - now);
      }
    }
  }

  const waitSeconds = Number.isFinite(minWaitMs) && minWaitMs > 0 ? Math.ceil(minWaitMs / 1000) : 0;

  if (
    cachedSnapshot.activeTotal !== activeTotal ||
    cachedSnapshot.queuedTotal !== queuedTotal ||
    cachedSnapshot.waitSeconds !== waitSeconds ||
    cachedSnapshot.waitingOnQuota !== waitingOnQuota
  ) {
    cachedSnapshot = { activeTotal, queuedTotal, waitSeconds, waitingOnQuota };
    for (const l of listeners) l();
  }

  // Run a 1s countdown ticker only while queued items are waiting on a timed quota/cooldown window
  if (queuedTotal > 0 && waitSeconds > 0) {
    if (!ticker) {
      ticker = setInterval(() => {
        recomputeSnapshot();
      }, 1000);
    }
  } else if (ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

function getOrCreateBucket(key: string, maxConcurrent: number, maxPerMinute: number): KeyBucket {
  let b = buckets.get(key);
  if (!b) {
    b = {
      key,
      maxConcurrent,
      maxPerMinute,
      active: 0,
      timestamps: [],
      cooldownUntil: 0,
      lastReleaseAt: 0,
      queue: [],
      timer: null,
    };
    buckets.set(key, b);
  } else {
    b.maxConcurrent = maxConcurrent;
    b.maxPerMinute = maxPerMinute;
  }
  return b;
}

function createLease(b: KeyBucket): SlotLease {
  b.active += 1;
  b.timestamps.push(Date.now());
  let released = false;
  return {
    release: () => {
      if (released) return;
      released = true;
      b.active = Math.max(0, b.active - 1);
      b.lastReleaseAt = Date.now();
      pumpBucket(b);
    },
  };
}

function scheduleBucketTimer(b: KeyBucket, delayMs: number) {
  if (b.timer) {
    clearTimeout(b.timer);
    b.timer = null;
  }
  if (!Number.isFinite(delayMs) || delayMs <= 0) return;
  b.timer = setTimeout(() => {
    b.timer = null;
    pumpBucket(b);
  }, delayMs + 20);
}

function pumpBucket(b: KeyBucket) {
  if (b.timer) {
    clearTimeout(b.timer);
    b.timer = null;
  }

  while (b.queue.length > 0) {
    const now = Date.now();
    const delay = nextAvailableDelayMs(b, now);
    if (delay === 0) {
      const next = b.queue.shift()!;
      next.cleanupAbort?.();
      const lease = createLease(b);
      next.onActive?.();
      next.resolve(lease);
    } else {
      if (Number.isFinite(delay)) {
        scheduleBucketTimer(b, delay);
      }
      break;
    }
  }

  recomputeSnapshot();
}

/** Derives a shared per-API-key bucket identifier so all models sharing a key share one queue. */
export function bucketKeyFor(apiKey: string, baseUrl: string, format: string): string {
  if (format === "mock") return "__mock__";
  const trimmedKey = apiKey.trim();
  if (trimmedKey) return `key:${trimmedKey}`;
  try {
    return `host:${new URL(baseUrl).host.toLowerCase()}`;
  } catch {
    return `url:${baseUrl.trim().toLowerCase()}`;
  }
}

/** Applies a temporary cooldown to a key bucket (used when upstream returns HTTP 429 / Retry-After). */
export function noteRateLimitCooldown(bucketKey: string, waitMs: number) {
  const b = buckets.get(bucketKey);
  if (!b) return;
  const until = Date.now() + Math.max(1000, waitMs);
  if (until > b.cooldownUntil) {
    b.cooldownUntil = until;
  }
  pumpBucket(b);
}

/**
 * Acquires an execution lease for an API key, waiting automatically in queue
 * if active concurrent requests or requests/minute exceed the key's limits.
 */
export function acquireKeySlot(opts: QueueAcquireOptions): Promise<SlotLease> {
  const {
    bucketKey,
    maxConcurrent,
    maxPerMinute,
    priority = 0,
    signal,
    onQueued,
    onActive,
  } = opts;

  if (signal?.aborted) {
    return Promise.reject(new Error("Dihentikan."));
  }

  // Unlimited bucket shortcut
  if (bucketKey === "__mock__" || (maxConcurrent <= 0 && maxPerMinute <= 0)) {
    onActive?.();
    return Promise.resolve({ release: () => {} });
  }

  const b = getOrCreateBucket(bucketKey, maxConcurrent, maxPerMinute);
  const now = Date.now();

  // Fast path: no queue ahead and slot is immediately available
  if (b.queue.length === 0 && nextAvailableDelayMs(b, now) === 0) {
    const lease = createLease(b);
    onActive?.();
    recomputeSnapshot();
    return Promise.resolve(lease);
  }

  onQueued?.();

  return new Promise<SlotLease>((resolve, reject) => {
    const waiter: Waiter = {
      priority,
      enqueuedAt: now,
      resolve,
      reject,
      onActive,
    };

    if (signal) {
      const onAbort = () => {
        const idx = b.queue.indexOf(waiter);
        if (idx >= 0) {
          b.queue.splice(idx, 1);
          recomputeSnapshot();
        }
        reject(new Error("Dihentikan."));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      waiter.cleanupAbort = () => signal.removeEventListener("abort", onAbort);
    }

    // Insert preserving priority (higher priority ahead, FIFO within same priority)
    let insertAt = b.queue.length;
    for (let i = 0; i < b.queue.length; i++) {
      if (priority > b.queue[i].priority) {
        insertAt = i;
        break;
      }
    }
    b.queue.splice(insertAt, 0, waiter);
    pumpBucket(b);
  });
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot(): QueueSnapshot {
  return cachedSnapshot;
}

const SERVER_SNAPSHOT: QueueSnapshot = {
  activeTotal: 0,
  queuedTotal: 0,
  waitSeconds: 0,
  waitingOnQuota: false,
};

function getServerSnapshot(): QueueSnapshot {
  return SERVER_SNAPSHOT;
}

/** React hook providing live queue telemetry (active requests, queued count, and quota countdown). */
export function useQueueStatus(): QueueSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
