/**
 * Liveness (`/health`) and Readiness (`/ready`) routes.
 *
 * Why two endpoints?
 * - `/health` tells Docker/Render "the Node.js process is alive" (no DB calls).
 * - `/ready` pings MongoDB and Redis to confirm the API is ready for real traffic.
 */

import { Router } from "express";
import { env } from "../config/env.js";
import { pingDB } from "../config/db.js";
import { pingRedis } from "../config/redis.js";
import { asyncHandler } from "../middleware/errorHandler.js";

const router = Router();

router.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: env.APP_NAME,
    version: env.APP_VERSION,
    environment: env.ENVIRONMENT,
  });
});

router.get(
  "/ready",
  asyncHandler(async (_req, res) => {
    const [mongoOk, redisOk] = await Promise.all([pingDB(), pingRedis()]);
    const allReady = mongoOk && redisOk;

    res.status(allReady ? 200 : 503).json({
      status: allReady ? "ready" : "degraded",
      checks: {
        mongodb: mongoOk ? "up" : "down",
        redis: redisOk ? "up" : "down",
      },
    });
  })
);

export default router;
