/**
 * MongoDB connection management (Mongoose) and Atlas Vector Search index setup.
 *
 * Why both Mongoose AND the native `db.collection('chunks')` handle?
 * - Mongoose gives clean schemas, validation, and models for users, workspaces, tickets, etc.
 * - For Atlas Vector Search (`$vectorSearch` and `createSearchIndex`), we talk directly
 *   to `mongoose.connection.db` so we can pass the exact `workspace_id` pre-filter.
 */

import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "./logger.js";

export const CHUNKS_VECTOR_INDEX_NAME = "chunks_vector_index";

/**
 * Open the shared MongoDB connection pool at server startup.
 */
export async function connectDB() {
  mongoose.set("strictQuery", true);
  await mongoose.connect(env.MONGO_URI, {
    dbName: env.MONGO_DB_NAME,
    serverSelectionTimeoutMS: 5000,
  });
  logger.info("Connected to MongoDB", { dbName: env.MONGO_DB_NAME });
}

/**
 * Close the MongoDB connection pool gracefully on shutdown.
 */
export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info("Closed MongoDB connection");
  }
}

/**
 * Ping MongoDB for the `/ready` readiness probe.
 * @returns {Promise<boolean>}
 */
export async function pingDB() {
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      return false;
    }
    await mongoose.connection.db.admin().command({ ping: 1 });
    return true;
  } catch (err) {
    logger.warn("MongoDB readiness check failed", { error: err.message });
    return false;
  }
}

/**
 * Create the Atlas Vector Search index on `chunks.embedding` if it doesn't exist yet.
 *
 * Critical multi-tenancy detail:
 * Declaring `workspace_id` as a `filter` field lets `$vectorSearch` pre-filter
 * chunks to ONE college before calculating similarity scores.
 */
export async function ensureVectorIndex() {
  const db = mongoose.connection.db;
  if (!db) return;

  try {
    const existingCollections = await db.listCollections({ name: "chunks" }).toArray();
    if (existingCollections.length === 0) {
      await db.createCollection("chunks");
    }

    const chunks = db.collection("chunks");
    const existingIndexes = await chunks.listSearchIndexes(CHUNKS_VECTOR_INDEX_NAME).toArray();

    if (existingIndexes.length > 0) {
      logger.info("Vector search index already exists", { index: CHUNKS_VECTOR_INDEX_NAME });
      return;
    }

    await chunks.createSearchIndex({
      name: CHUNKS_VECTOR_INDEX_NAME,
      type: "vectorSearch",
      definition: {
        fields: [
          {
            type: "vector",
            path: "embedding",
            numDimensions: env.EMBEDDING_DIMENSIONS,
            similarity: "cosine",
          },
          {
            type: "filter",
            path: "workspace_id",
          },
        ],
      },
    });

    logger.info("Created Atlas Vector Search index", {
      index: CHUNKS_VECTOR_INDEX_NAME,
      dimensions: env.EMBEDDING_DIMENSIONS,
    });
  } catch (err) {
    // Don't crash local startup if `mongot` inside mongodb-atlas-local is still warming up.
    logger.warn("Skipping vector search index creation (Atlas/mongot may still be starting)", {
      error: err.message,
    });
  }
}
