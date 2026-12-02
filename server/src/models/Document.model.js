/**
 * Mongoose model for the `documents` collection (uploaded college PDF/TXT files).
 */

import mongoose from "mongoose";

export const DOCUMENT_STATUSES = ["queued", "processing", "ready", "failed"];

const documentSchema = new mongoose.Schema(
  {
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    filename: { type: String, required: true, trim: true },
    storage_path: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, default: "general", trim: true },
    status: { type: String, enum: DOCUMENT_STATUSES, default: "queued" },
    error: { type: String, default: null },
    page_count: { type: Number, default: 0 },
    chunk_count: { type: Number, default: 0 },
    uploaded_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    file_hash: { type: String, required: true },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

// All tenant indexes start with `workspace_id`.
documentSchema.index({ workspace_id: 1, created_at: -1 });
documentSchema.index({ workspace_id: 1, file_hash: 1 }, { unique: true });
documentSchema.index({ workspace_id: 1, status: 1 });

export const DocumentModel =
  mongoose.models.Document || mongoose.model("Document", documentSchema);

/**
 * Serialize a Document record safely (never expose internal `storage_path` on disk).
 * @param {object} doc
 */
export function serializeDocument(doc) {
  return {
    id: String(doc._id),
    workspace_id: String(doc.workspace_id),
    filename: doc.filename,
    title: doc.title,
    category: doc.category,
    status: doc.status,
    error: doc.error ?? null,
    page_count: doc.page_count ?? 0,
    chunk_count: doc.chunk_count ?? 0,
    uploaded_by: String(doc.uploaded_by),
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}
