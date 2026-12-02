/**
 * Mongoose model for the `chunks` collection (text chunks + Gemini vector embeddings).
 */

import mongoose from "mongoose";

const chunkSchema = new mongoose.Schema(
  {
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    document_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Document",
      required: true,
    },
    text: { type: String, required: true },
    embedding: { type: [Number], required: true },
    page: { type: Number, default: 1 },
    chunk_index: { type: Number, required: true },
    source_title: { type: String, required: true },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

chunkSchema.index({ workspace_id: 1, document_id: 1, chunk_index: 1 });

export const Chunk = mongoose.models.Chunk || mongoose.model("Chunk", chunkSchema);
