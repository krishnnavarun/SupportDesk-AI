/**
 * Server entry point: connects MongoDB + Redis, creates search indexes, attaches
 * WebSockets on `/ws`, starts the HTTP server, and handles graceful shutdown.
 */

import http from "node:http";
import { createApp } from "./app.js";
import { connectDB, disconnectDB, ensureVectorIndex } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { closeIngestQueue } from "./config/queue.js";
import { connectRedis, disconnectRedis } from "./config/redis.js";
import { closeWebSocketServer, initWebSocketServer } from "./ws/wsServer.js";

async function startServer() {
  await connectDB();
  await ensureVectorIndex();
  await connectRedis();

  const app = createApp();
  const server = http.createServer(app);
  await initWebSocketServer(server);

  server.listen(env.PORT, () => {
    logger.info(`${env.APP_NAME} listening on http://localhost:${env.PORT}`, {
      environment: env.ENVIRONMENT,
    });
  });

  async function shutdown(signal) {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await closeWebSocketServer();
      await closeIngestQueue();
      await disconnectRedis();
      await disconnectDB();
      process.exit(0);
    });
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

startServer().catch((err) => {
  logger.error("Failed to start server", { error: err.message, stack: err.stack });
  process.exit(1);
});
