/**
 * Mongoose model for the `tickets` collection (queries and service requests).
 */

import mongoose from "mongoose";

export const TICKET_TYPES = ["query", "service_request"];
export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"];
export const TICKET_STATUSES = [
  "open",
  "in_progress",
  "waiting_approval",
  "resolved",
  "closed",
];

const historyEntrySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: "" },
    actor_id: { type: String, default: null },
    actor_role: { type: String, default: "system" },
    changed_at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ticketSchema = new mongoose.Schema(
  {
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    conversation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    type: { type: String, enum: TICKET_TYPES, default: "query" },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    category: { type: String, default: "general", trim: true },
    priority: { type: String, enum: TICKET_PRIORITIES, default: "medium" },
    sentiment: { type: String, default: "neutral" },
    status: { type: String, enum: TICKET_STATUSES, default: "open" },
    assigned_to: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    history: { type: [historyEntrySchema], default: [] },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

ticketSchema.index({ workspace_id: 1, created_by: 1, created_at: -1 });
ticketSchema.index({ workspace_id: 1, status: 1, priority: 1, created_at: -1 });
ticketSchema.index({ workspace_id: 1, assigned_to: 1, status: 1 });

export const Ticket = mongoose.models.Ticket || mongoose.model("Ticket", ticketSchema);

export function serializeTicket(doc) {
  return {
    id: String(doc._id),
    workspace_id: String(doc.workspace_id),
    created_by: String(doc.created_by),
    conversation_id: doc.conversation_id ? String(doc.conversation_id) : null,
    type: doc.type,
    title: doc.title,
    description: doc.description,
    category: doc.category,
    priority: doc.priority,
    sentiment: doc.sentiment,
    status: doc.status,
    assigned_to: doc.assigned_to ? String(doc.assigned_to) : null,
    history: doc.history || [],
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}
