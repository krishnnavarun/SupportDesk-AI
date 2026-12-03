/**
 * Gemini embeddings wrapper using LangChain.js (`GoogleGenerativeAIEmbeddings`).
 *
 * Model name comes strictly from `env.EMBEDDING_MODEL` (never hard-coded).
 * Batching + exponential backoff retry protect against Gemini rate limits during
 * large PDF uploads.
 */

import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { env } from "../../config/env.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createEmbeddingsClient() {
  if (!env.GOOGLE_API_KEY || env.GOOGLE_API_KEY === "your-google-api-key-here") {
    throw new Error("GOOGLE_API_KEY is not configured in server/.env");
  }
  return new GoogleGenerativeAIEmbeddings({
    apiKey: env.GOOGLE_API_KEY,
    model: env.EMBEDDING_MODEL,
    maxRetries: 0,
  });
}

async function withRetry(fn, maxRetries = 3) {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      attempt += 1;
      if (attempt > maxRetries) throw err;
      const backoffMs = 1000 * 2 ** (attempt - 1);
      await sleep(backoffMs);
    }
  }
}

/**
 * Embed an array of text chunks in batches with retry + exponential backoff.
 * @param {string[]} texts
 * @param {{ batchSize?: number, embeddingsClient?: object }} [opts]
 * @returns {Promise<number[][]>}
 */
export async function embedTextsInBatches(
  texts,
  { batchSize = 20, embeddingsClient = null } = {}
) {
  if (texts.length === 0) return [];

  const client = embeddingsClient || createEmbeddingsClient();
  const vectors = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const batchVectors = await withRetry(() => client.embedDocuments(batch));
    vectors.push(...batchVectors);
  }

  return vectors;
}

/**
 * Embed a single search query string (used by RAG retrieval in Phase 5).
 * @param {string} query
 * @returns {Promise<number[]>}
 */
export async function embedQuery(query, embeddingsClient = null) {
  const client = embeddingsClient || createEmbeddingsClient();
  return withRetry(() => client.embedQuery(query));
}
