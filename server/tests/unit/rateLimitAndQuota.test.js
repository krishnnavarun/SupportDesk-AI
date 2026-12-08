import { describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "../../src/middleware/rateLimit.js";
import { estimateTokens } from "../../src/services/quota.service.js";

function createFakeRedis() {
  const counts = new Map();
  return {
    async incr(key) {
      const next = (counts.get(key) || 0) + 1;
      counts.set(key, next);
      return next;
    },
    async expire() {
      return 1;
    },
    async ttl() {
      return 42;
    },
  };
}

describe("Phase 8 Unit: Redis Rate Limiter & Token Estimator", () => {
  it("allows requests within limit and returns 429 with Retry-After when exceeded", async () => {
    const fakeRedis = createFakeRedis();
    const limiter = createRateLimiter({
      prefix: "chat",
      limit: 2,
      windowSeconds: 60,
      keyFn: () => "user-1",
      redisClient: fakeRedis,
    });

    const makeRes = () => {
      const headers = {};
      return {
        headers,
        statusCode: 200,
        body: null,
        setHeader(k, v) {
          headers[k] = v;
        },
        status(code) {
          this.statusCode = code;
          return {
            json: (payload) => {
              this.body = payload;
            },
          };
        },
      };
    };

    const next1 = vi.fn();
    await limiter({}, makeRes(), next1);
    expect(next1).toHaveBeenCalledTimes(1);

    const next2 = vi.fn();
    await limiter({}, makeRes(), next2);
    expect(next2).toHaveBeenCalledTimes(1);

    const next3 = vi.fn();
    const res3 = makeRes();
    await limiter({}, res3, next3);
    expect(next3).not.toHaveBeenCalled();
    expect(res3.statusCode).toBe(429);
    expect(res3.headers["Retry-After"]).toBe("42");
    expect(res3.body.error).toContain("Too many requests");
  });

  it("estimates token counts from character length", () => {
    expect(estimateTokens("hello world", "answer text here")).toBeGreaterThan(0);
  });
});
