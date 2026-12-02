/**
 * Mongoose model for the `users` collection.
 *
 * Notice:
 * - `email` is globally unique (for login).
 * - Compound index `{ workspace_id: 1, role: 1 }` keeps tenant queries fast.
 * - `serializeUser()` explicitly picks safe fields so `password_hash` and
 *   `refresh_token_hash` can NEVER leak in API responses.
 */

import mongoose from "mongoose";

export const USER_ROLES = ["admin", "agent", "student"];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password_hash: { type: String, required: true },
    role: { type: String, enum: USER_ROLES, required: true },
    workspace_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },
    refresh_token_hash: { type: String, default: null },
  },
  {
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
  }
);

userSchema.index({ workspace_id: 1, role: 1 });

export const User = mongoose.models.User || mongoose.model("User", userSchema);

/**
 * Strip sensitive hash fields before returning a user to clients.
 * @param {object} doc
 */
export function serializeUser(doc) {
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    workspace_id: String(doc.workspace_id),
    created_at: doc.created_at,
    updated_at: doc.updated_at,
  };
}
