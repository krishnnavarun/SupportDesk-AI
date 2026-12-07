/**
 * Mongoose model for logging guardrail triggers (`prompt_injection`, `off_topic`, `medical_legal`, `output_pii`).
 */

import mongoose from "mongoose";

const guardrailLogSchema = new mongoose.Schema(
  {
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    conversation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      default: null,
    },
    trigger_type: {
      type: String,
      enum: ["prompt_injection", "off_topic", "medical_legal", "input_limit", "output_pii"],
      required: true,
    },
    reason: { type: String, default: "" },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

guardrailLogSchema.index({ workspace_id: 1, created_at: -1 });

export const GuardrailLog =
  mongoose.models.GuardrailLog || mongoose.model("GuardrailLog", guardrailLogSchema);
