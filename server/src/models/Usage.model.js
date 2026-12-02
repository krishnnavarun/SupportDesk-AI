/**
 * Mongoose model for the `usage` collection (daily message quotas per user & workspace).
 */

import mongoose from "mongoose";

const usageSchema = new mongoose.Schema(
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
    date: { type: String, required: true }, // YYYY-MM-DD (UTC)
    message_count: { type: Number, default: 0 },
    token_estimate: { type: Number, default: 0 },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

// Unique compound index starting with `workspace_id` for fast atomic quota increments.
usageSchema.index({ workspace_id: 1, user_id: 1, date: 1 }, { unique: true });

export const Usage = mongoose.models.Usage || mongoose.model("Usage", usageSchema);
