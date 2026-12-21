import { ERRORS, errorResponse } from "./contracts.js";

export function createRateLimiter({ windowMs, max, maxKeys = 10_000 }) {
  const buckets = new Map();

  function evictIfNeeded(now) {
    if (buckets.size < maxKeys) return;
    for (const [k, v] of buckets) {
      if (now >= v.reset) buckets.delete(k);
    }
    while (buckets.size >= maxKeys) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }

  function isBlocked(key) {
    const entry = buckets.get(key);
    if (!entry) return { blocked: false, retryAfterSeconds: 0 };
    const now = Date.now();
    if (now >= entry.reset) {
      buckets.delete(key);
      return { blocked: false, retryAfterSeconds: 0 };
    }
    if (entry.count >= max) {
      return { blocked: true, retryAfterSeconds: Math.max(1, Math.ceil((entry.reset - now) / 1000)) };
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }

  function check(key) {
    const now = Date.now();
    let entry = buckets.get(key);
    if (!entry || now >= entry.reset) {
      evictIfNeeded(now);
      entry = { count: 0, reset: now + windowMs };
    } else {
      buckets.delete(key);
    }
    entry.count += 1;
    buckets.set(key, entry);
    const allowed = entry.count <= max;
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.reset - now) / 1000));
    return { allowed, retryAfterSeconds, remaining: Math.max(0, max - entry.count) };
  }

  function resetKey(key) {
    buckets.delete(key);
  }

  function middleware(keyFn, message = ERRORS.RATE_LIMITED) {
    return (req, res, next) => {
      const key = keyFn(req);
      if (!key) return next();
      const result = check(key);
      if (!result.allowed) {
        res.setHeader("retry-after", String(result.retryAfterSeconds));
        return res.status(429).json(errorResponse("RATE_LIMITED", message));
      }
      next();
    };
  }

  return { isBlocked, check, resetKey, middleware, clear: () => buckets.clear(), size: () => buckets.size };
}
