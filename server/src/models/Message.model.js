/**
 * Mongoose model for the `messages` collection (student, AI, agent, and system messages).
 */

import mongoose from "mongoose";

export const SENDER_TYPES = ["student", "ai", "agent", "system"];

const citationSchema = new mongoose.Schema(
  {
    document_id: { type: String, required: true },
    title: { type: String, required: true },
    page: { type: Number, default: 1 },
    snippet: { type: String, required: true },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    conversation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
    sender_type: { type: String, enum: SENDER_TYPES, required: true },
    sender_id: { type: String, default: null },
    content: { type: String, required: true },
    citations: { type: [citationSchema], default: [] },
    tool_calls: { type: [mongoose.Schema.Types.Mixed], default: [] },
    rating: {
      score: { type: String, enum: ["up", "down"], default: undefined },
      comment: { type: String, default: undefined },
      rated_at: { type: Date, default: undefined },
    },
    confidence: { type: Number, default: null },
    is_draft: { type: Boolean, default: false },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

messageSchema.index({ workspace_id: 1, conversation_id: 1, created_at: 1 });

export const Message =
  mongoose.models.Message || mongoose.model("Message", messageSchema);

export function serializeMessage(doc) {
  return {
    id: String(doc._id),
    workspace_id: String(doc.workspace_id),
    conversation_id: String(doc.conversation_id),
    sender_type: doc.sender_type,
    sender_id: doc.sender_id ? String(doc.sender_id) : null,
    content: doc.content,
    citations: doc.citations || [],
    tool_calls: doc.tool_calls || [],
    rating: doc.rating?.score ? doc.rating : null,
    confidence: doc.confidence ?? null,
    is_draft: Boolean(doc.is_draft),
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}
