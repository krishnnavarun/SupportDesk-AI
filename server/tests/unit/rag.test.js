import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import {
  buildRagMessages,
  computeConfidence,
  parseCitations,
  streamRagAnswer,
} from "../../src/services/rag/generator.js";
import {
  buildVectorSearchPipeline,
  rerankChunks,
} from "../../src/services/rag/retriever.js";

describe("Phase 5 Unit: Vector Pre-Filter, Citations, Confidence & Grounding", () => {
  it("builds $vectorSearch pipeline with strict workspace_id ObjectId pre-filter", () => {
    const wsId = "65f111111111111111111111";
    const pipeline = buildVectorSearchPipeline({
      workspaceId: wsId,
      queryVector: [0.1, 0.2, 0.3],
      topK: 6,
    });

    expect(pipeline[0].$vectorSearch.filter).toEqual({
      workspace_id: new mongoose.Types.ObjectId(wsId),
    });
    expect(pipeline[0].$vectorSearch.limit).toBe(6);
  });

  it("parses valid [n] citations and ignores hallucinated citation numbers", () => {
    const chunks = [
      {
        document_id: "doc1",
        source_title: "Hostel Rules",
        page: 4,
        chunk_index: 0,
        text: "Hostel gates close at 9:00 PM every day.",
        score: 0.85,
      },
      {
        document_id: "doc2",
        source_title: "Bus Schedule",
        page: 2,
        chunk_index: 1,
        text: "Morning bus leaves at 7:30 AM.",
        score: 0.72,
      },
    ];

    const citations = parseCitations(
      "Hostel gates close at 9 PM [1]. Also check [99] and [0] and [1].",
      chunks
    );

    expect(citations).toHaveLength(1);
    expect(citations[0]).toMatchObject({
      document_id: "doc1",
      title: "Hostel Rules",
      page: 4,
    });
  });

  it("computes confidence and reranks chunks by lexical overlap", () => {
    const chunks = [
      { text: "General campus notice", score: 0.75 },
      { text: "Hostel curfew and gate timings notice", score: 0.72 },
    ];
    const reranked = rerankChunks("hostel gate timings", chunks);
    expect(reranked[0].text).toContain("Hostel curfew");

    expect(computeConfidence([], [])).toBe(0);
    expect(computeConfidence(chunks, [{ document_id: "d1" }])).toBe(0.9);
  });

  it("wraps retrieved context inside delimiters and streams mocked LLM tokens", async () => {
    const chunks = [
      {
        document_id: "doc1",
        source_title: "Fee Circular",
        page: 1,
        chunk_index: 0,
        text: "Semester fee deadline is August 15.",
        score: 0.88,
      },
    ];

    const messages = buildRagMessages({
      question: "When is the fee deadline?",
      retrievedChunks: chunks,
    });
    expect(String(messages[1].content)).toContain("<retrieved_context>");
    expect(String(messages[1].content)).toContain("[1] Source: Fee Circular (Page 1)");

    const fakeModel = {
      async *stream() {
        yield { content: "The fee deadline " };
        yield { content: "is August 15 [1]." };
      },
    };

    const tokens = [];
    const result = await streamRagAnswer({
      question: "When is the fee deadline?",
      retrievedChunks: chunks,
      onToken: async (t) => tokens.push(t),
      chatModel: fakeModel,
    });

    expect(tokens.join("")).toBe("The fee deadline is August 15 [1].");
    expect(result.citations).toHaveLength(1);
    expect(result.lowConfidence).toBe(false);
  });
});
