/**
 * Standalone BullMQ worker process for background PDF/TXT ingestion.
 *
 * Run alongside the API server in development:
 *   npm run worker
 *
 * Why a separate process?
 * Parsing PDFs, splitting text, and calling Gemini embeddings takes several seconds.
 * Running this inside BullMQ keeps the Express API fast and non-blocking for students.
 */

import { Worker } from "bullmq";
import { connectDB, disconnectDB } from "../config/db.js";
import { logger } from "../config/logger.js";
import { createBullConnection, INGEST_QUEUE_NAME } from "../config/queue.js";
import { connectRedis, disconnectRedis } from "../config/redis.js";
import { ingestDocumentJob } from "../services/ingestion.service.js";

async function startWorker() {
  await connectDB();
  await connectRedis();

  const workerConnection = createBullConnection();
  const worker = new Worker(
    INGEST_QUEUE_NAME,
    async (job) => {
      const { documentId, workspaceId } = job.data;
      logger.info("Processing ingestion job", { jobId: job.id, documentId, workspaceId });
      await ingestDocumentJob(documentId, workspaceId);
    },
    {
      connection: workerConnection,
      concurrency: 2,
    }
  );

  worker.on("failed", (job, err) => {
    logger.error("Ingestion job failed", {
      jobId: job?.id,
      error: err.message,
    });
  });

  logger.info("BullMQ ingestion worker listening", { queue: INGEST_QUEUE_NAME });

  async function shutdown(signal) {
    logger.info(`Worker received ${signal}, shutting down...`);
    await worker.close();
    await workerConnection.quit();
    await disconnectRedis();
    await disconnectDB();
    process.exit(0);
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

startWorker().catch((err) => {
  logger.error("Worker failed to start", { error: err.message, stack: err.stack });
  process.exit(1);
});
