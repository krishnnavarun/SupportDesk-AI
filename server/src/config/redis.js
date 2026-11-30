/**
 * Shared Redis client lifecycle (used for readiness checks, rate limiting, and BullMQ).
 */

import { createClient } from "redis";
import { env } from "./env.js";
import { logger } from "./logger.js";

let redisClient = null;

/**
 * Connect the shared Redis client at server startup.
 */
export async function connectRedis() {
  redisClient = createClient({
    url: env.REDIS_URL,
    socket: {
      connectTimeout: 5000,
    },
  });

  redisClient.on("error", (err) => {
    logger.warn("Redis client error", { error: err.message });
  });

  await redisClient.connect();
  logger.info("Connected to Redis");
}

/**
 * Disconnect Redis cleanly during server shutdown.
 */
export async function disconnectRedis() {
  if (redisClient && redisClient.isOpen) {
    await redisClient.quit();
    redisClient = null;
    logger.info("Closed Redis connection");
  }
}

/**
 * Return the active Redis client instance.
 */
export function getRedisClient() {
  if (!redisClient || !redisClient.isOpen) {
    throw new Error("Redis client is not connected.");
  }
  return redisClient;
}

/**
 * Ping Redis for the `/ready` readiness probe.
 * @returns {Promise<boolean>}
 */
export async function pingRedis() {
  try {
    if (!redisClient || !redisClient.isOpen) {
      return false;
    }
    const reply = await redisClient.ping();
    return reply === "PONG";
  } catch (err) {
    logger.warn("Redis readiness check failed", { error: err.message });
    return false;
  }
}
