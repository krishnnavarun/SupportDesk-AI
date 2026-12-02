/**
 * BullMQ queue configuration using `ioredis`.
 *
 * Why BullMQ needs `maxRetriesPerRequest: null`?
 * BullMQ uses blocking Redis commands (`BRPOPLPUSH` / `BZPOPMIN`) that wait for new
 * background jobs. `ioredis` requires `maxRetriesPerRequest: null` so long-waiting
 * worker connections don't time out and throw errors.
 */

import { Queue } from "bullmq";
import IORedis from "ioredis";
import { env } from "./env.js";

export const INGEST_QUEUE_NAME = "document-ingestion";

let sharedQueue = null;
let queueConnection = null;

export function createBullConnection() {
  return new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
  });
}

export function getIngestQueue() {
  if (!sharedQueue) {
    queueConnection = createBullConnection();
    sharedQueue = new Queue(INGEST_QUEUE_NAME, {
      connection: queueConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    });
  }
  return sharedQueue;
}

export async function enqueueIngestJob({ documentId, workspaceId }) {
  const queue = getIngestQueue();
  await queue.add(
    "ingest-document",
    { documentId: String(documentId), workspaceId: String(workspaceId) },
    { jobId: `ingest-${documentId}-${Date.now()}` }
  );
}

export async function closeIngestQueue() {
  if (sharedQueue) {
    await sharedQueue.close();
    sharedQueue = null;
  }
  if (queueConnection) {
    await queueConnection.quit();
    queueConnection = null;
  }
}
