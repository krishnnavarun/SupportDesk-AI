/**
 * Redis-backed sliding-window / fixed-window rate limiter returning `429` + `Retry-After`.
 *
 * Notice:
 * - In unit/integration tests where Redis is not connected (`getRedisClient` throws),
 *   rate limiting safely passes through unless a custom `redisClient` is injected for
 *   rate-limiter tests!
 */

import { logger } from "../config/logger.js";
import { getRedisClient } from "../config/redis.js";

/**
 * Core rate-limit check using Redis INCR + EXPIRE (returns `{ allowed, remaining, retryAfter }`).
 */
export async function checkRateLimit({ key, limit, windowSeconds = 60, redisClient = null }) {
  let client = redisClient;
  if (!client) {
    try {
      client = getRedisClient();
    } catch {
      // Redis not connected (e.g., unit tests without Redis) -> fail open.
      return { allowed: true, remaining: limit, retryAfter: 0 };
    }
  }

  try {
    const count = await client.incr(key);
    if (count === 1) {
      await client.expire(key, windowSeconds);
    }

    if (count > limit) {
      const ttl = await client.ttl(key);
      const retryAfter = ttl > 0 ? ttl : windowSeconds;
      return { allowed: false, remaining: 0, retryAfter };
    }

    return { allowed: true, remaining: Math.max(0, limit - count), retryAfter: 0 };
  } catch (err) {
    logger.warn("Rate limiter Redis check failed; failing open", { error: err.message });
    return { allowed: true, remaining: limit, retryAfter: 0 };
  }
}

/**
 * Express middleware factory for rate limiting by IP, authenticated user, or guest key.
 */
export function createRateLimiter({
  prefix,
  limit,
  windowSeconds = 60,
  keyFn,
  redisClient = null,
}) {
  return async (req, res, next) => {
    const identifier = keyFn ? keyFn(req) : req.ip || "unknown";
    const key = `rl:${prefix}:${identifier}`;
    const result = await checkRateLimit({ key, limit, windowSeconds, redisClient });

    res.setHeader("X-RateLimit-Limit", String(limit));
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));

    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfter));
      return res.status(429).json({
        error: "Too many requests. Please slow down and try again shortly.",
        details: { retry_after_seconds: result.retryAfter },
      });
    }

    return next();
  };
}
