// Best-effort request limiter for the Pages worker.
//
// Cloudflare Pages has no rate limiting binding, so this counts in memory.
// Each worker isolate keeps its own counts, and Cloudflare starts and drops
// isolates whenever it likes. That is enough to slow one client hammering one
// location. It is not a global quota: the zone's WAF rate limiting rule is
// the hard limit.

export const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 10_000;

type RateWindow = { startedAt: number; count: number };
const windows = new Map<string, RateWindow>();

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function takeRequest(key: string, limit: number, now = Date.now()): RateLimitResult {
  const current = windows.get(key);
  if (!current || now - current.startedAt >= RATE_LIMIT_WINDOW_MS) {
    if (!current && windows.size >= MAX_TRACKED_KEYS) dropFinishedWindows(now);
    windows.set(key, { startedAt: now, count: 1 });
    return { allowed: true };
  }
  if (current.count >= limit) {
    const remainingMs = current.startedAt + RATE_LIMIT_WINDOW_MS - now;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)) };
  }
  current.count += 1;
  return { allowed: true };
}

// Memory stays bounded even if every key is still inside its window. Clearing
// forgets live counts, which is the cheaper failure for a best-effort limiter.
function dropFinishedWindows(now: number): void {
  for (const [key, window] of windows) {
    if (now - window.startedAt >= RATE_LIMIT_WINDOW_MS) windows.delete(key);
  }
  if (windows.size >= MAX_TRACKED_KEYS) windows.clear();
}

export function resetRateLimits(): void {
  windows.clear();
}
