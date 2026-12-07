/**
 * Mongoose model for the `conversations` collection.
 * Tracks channel (`web` | `widget`), handover state (`ai` | `waiting_human` | `human` | `resolved`),
 * rolling memory summary, and assigned staff member.
 */

import mongoose from "mongoose";

export const CONVERSATION_STATUSES = ["ai", "waiting_human", "human", "resolved"];
export const CONVERSATION_CHANNELS = ["web", "widget"];

const conversationSchema = new mongoose.Schema(
  {
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    channel: { type: String, enum: CONVERSATION_CHANNELS, default: "web" },
    status: { type: String, enum: CONVERSATION_STATUSES, default: "ai" },
    assigned_agent_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    title: { type: String, default: "New conversation", trim: true },
    summary: { type: String, default: "" },
    unread_count: { type: Number, default: 0 },
    last_message_at: { type: Date, default: Date.now },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

conversationSchema.index({ workspace_id: 1, user_id: 1, last_message_at: -1 });
conversationSchema.index({ workspace_id: 1, status: 1, last_message_at: -1 });
conversationSchema.index({ workspace_id: 1, assigned_agent_id: 1, status: 1 });

export const Conversation =
  mongoose.models.Conversation || mongoose.model("Conversation", conversationSchema);

export function serializeConversation(doc) {
  return {
    id: String(doc._id),
    workspace_id: String(doc.workspace_id),
    user_id: String(doc.user_id),
    channel: doc.channel,
    status: doc.status,
    assigned_agent_id: doc.assigned_agent_id ? String(doc.assigned_agent_id) : null,
    title: doc.title || "New conversation",
    summary: doc.summary || "",
    unread_count: doc.unread_count ?? 0,
    last_message_at: doc.last_message_at,
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}
