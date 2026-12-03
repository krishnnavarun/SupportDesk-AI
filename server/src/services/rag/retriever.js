/**
 * Atlas Vector Search retriever with strict `workspace_id` pre-filtering.
 *
 * Why pre-filter inside `$vectorSearch`?
 * If you filtered AFTER vector search, College A's top-6 results could include
 * College B's chunks and get dropped—leaving College A with fewer results or risking
 * cross-tenant leaks. Declaring `workspace_id` in `$vectorSearch.filter` ensures
 * MongoDB searches ONLY within the current student's college from step 1.
 */

import mongoose from "mongoose";
import { CHUNKS_VECTOR_INDEX_NAME } from "../../config/db.js";
import { env } from "../../config/env.js";
import { Chunk } from "../../models/Chunk.model.js";
import { embedQuery } from "./embeddings.js";

/**
 * Build the MongoDB aggregation pipeline for tenant-isolated vector search.
 */
export function buildVectorSearchPipeline({ workspaceId, queryVector, topK }) {
  const workspaceOid = new mongoose.Types.ObjectId(String(workspaceId));

  return [
    {
      $vectorSearch: {
        index: CHUNKS_VECTOR_INDEX_NAME,
        path: "embedding",
        queryVector,
        numCandidates: Math.max(topK * 10, 40),
        limit: topK,
        filter: { workspace_id: workspaceOid },
      },
    },
    {
      $project: {
        _id: 1,
        workspace_id: 1,
        document_id: 1,
        text: 1,
        page: 1,
        chunk_index: 1,
        source_title: 1,
        score: { $meta: "vectorSearchScore" },
      },
    },
  ];
}

/**
 * Optional lightweight lexical overlap reranker (when `RERANK_ENABLED=true`).
 * Blends vector cosine score (80%) with exact keyword overlap (20%).
 */
export function rerankChunks(query, chunks) {
  const queryTerms = new Set(
    query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3)
  );
  if (queryTerms.size === 0) return chunks;

  return [...chunks]
    .map((chunk) => {
      const textLower = (chunk.text || "").toLowerCase();
      let hits = 0;
      for (const term of queryTerms) {
        if (textLower.includes(term)) hits += 1;
      }
      const lexicalScore = hits / queryTerms.size;
      const combinedScore = 0.8 * (chunk.score ?? 0) + 0.2 * lexicalScore;
      return { ...chunk, score: Number(combinedScore.toFixed(4)) };
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Embed the student's question, query Atlas Vector Search for this workspace only,
 * drop weak matches below `similarityThreshold`, and optionally rerank.
 */
export async function retrieveRelevantChunks({
  workspaceId,
  query,
  topK = env.RETRIEVAL_TOP_K,
  similarityThreshold = env.SIMILARITY_THRESHOLD,
  rerankEnabled = env.RERANK_ENABLED,
  embedFn = embedQuery,
}) {
  const queryVector = await embedFn(query);
  const pipeline = buildVectorSearchPipeline({ workspaceId, queryVector, topK });

  const rawResults = await Chunk.aggregate(pipeline);
  const filtered = rawResults.filter((doc) => (doc.score ?? 0) >= similarityThreshold);

  return rerankEnabled ? rerankChunks(query, filtered) : filtered;
}
