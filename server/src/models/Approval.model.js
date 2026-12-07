/**
 * Mongoose model for the `approvals` collection (human-in-the-loop sensitive actions).
 */

import mongoose from "mongoose";

export const APPROVAL_STATUSES = ["pending", "approved", "rejected"];

const approvalSchema = new mongoose.Schema(
  {
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    ticket_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ticket",
      required: true,
    },
    conversation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    action: {
      name: { type: String, required: true },
      arguments: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    reason: { type: String, default: "" },
    requested_by: { type: String, default: "ai" },
    status: { type: String, enum: APPROVAL_STATUSES, default: "pending" },
    decided_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    decision_note: { type: String, default: null },
    decided_at: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

approvalSchema.index({ workspace_id: 1, status: 1, created_at: -1 });
approvalSchema.index({ workspace_id: 1, ticket_id: 1 });
approvalSchema.index({ workspace_id: 1, conversation_id: 1 });

export const Approval =
  mongoose.models.Approval || mongoose.model("Approval", approvalSchema);

export function serializeApproval(doc) {
  return {
    id: String(doc._id),
    workspace_id: String(doc.workspace_id),
    ticket_id: String(doc.ticket_id),
    conversation_id: doc.conversation_id ? String(doc.conversation_id) : null,
    action: doc.action,
    reason: doc.reason,
    requested_by: doc.requested_by,
    status: doc.status,
    decided_by: doc.decided_by ? String(doc.decided_by) : null,
    decision_note: doc.decision_note ?? null,
    decided_at: doc.decided_at ?? null,
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}
