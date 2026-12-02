/**
 * Mongoose model for the `workspaces` collection (one document per college).
 */

import mongoose from "mongoose";

export function defaultWorkspaceSettings() {
  return {
    assistant_name: "Campus Assistant",
    welcome_message:
      "Hi! Ask me anything about fees, exams, hostel, bus timings, or certificates.",
    brand_color: "#2563eb",
    escalation_keywords: ["urgent", "emergency", "complaint", "harassment", "talk to human"],
    sensitive_actions: ["fee_refund", "certificate_issuance", "hostel_change"],
    allowed_origins: [],
  };
}

const workspaceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    public_key: { type: String, required: true, unique: true, trim: true },
    owner_id: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    settings: {
      assistant_name: { type: String, default: "Campus Assistant" },
      welcome_message: {
        type: String,
        default:
          "Hi! Ask me anything about fees, exams, hostel, bus timings, or certificates.",
      },
      brand_color: { type: String, default: "#2563eb" },
      escalation_keywords: {
        type: [String],
        default: ["urgent", "emergency", "complaint", "harassment", "talk to human"],
      },
      sensitive_actions: {
        type: [String],
        default: ["fee_refund", "certificate_issuance", "hostel_change"],
      },
      allowed_origins: { type: [String], default: [] },
    },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

export const Workspace =
  mongoose.models.Workspace || mongoose.model("Workspace", workspaceSchema);

/**
 * Convert a workspace Mongoose doc into a clean JSON object with merged defaults.
 * @param {object} doc
 */
export function serializeWorkspace(doc) {
  const defaults = defaultWorkspaceSettings();
  const rawSettings = doc.settings?.toObject ? doc.settings.toObject() : doc.settings || {};

  return {
    id: String(doc._id),
    name: doc.name,
    slug: doc.slug,
    public_key: doc.public_key,
    owner_id: String(doc.owner_id),
    settings: { ...defaults, ...rawSettings },
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}
