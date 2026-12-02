/**
 * Business logic for workspace settings and tenant-isolated member management.
 */

import mongoose from "mongoose";
import { AppError } from "../middleware/errorHandler.js";
import { User } from "../models/User.model.js";
import {
  defaultWorkspaceSettings,
  serializeWorkspace,
  Workspace,
} from "../models/Workspace.model.js";

/**
 * Fetch the authenticated user's workspace (workspaceId always comes from JWT).
 */
export async function getWorkspaceById(workspaceId) {
  const workspace = await Workspace.findOne({ _id: workspaceId });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }
  return serializeWorkspace(workspace);
}

/**
 * Update workspace name and/or merge partial AI/widget settings.
 */
export async function updateWorkspace(workspaceId, payload) {
  const workspace = await Workspace.findOne({ _id: workspaceId });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }

  const updates = {};
  if (payload.name !== undefined) {
    updates.name = payload.name.trim();
  }

  if (payload.settings !== undefined) {
    const currentSettings = workspace.settings?.toObject
      ? workspace.settings.toObject()
      : workspace.settings || {};

    updates.settings = {
      ...defaultWorkspaceSettings(),
      ...currentSettings,
      ...payload.settings,
    };
  }

  const updated = await Workspace.findOneAndUpdate(
    { _id: workspaceId },
    { $set: updates },
    { new: true }
  );

  return serializeWorkspace(updated);
}

/**
 * List all members strictly inside `workspaceId`.
 */
export async function listMembers(workspaceId) {
  const workspace = await Workspace.findOne({ _id: workspaceId }, { owner_id: 1 });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }

  const ownerId = String(workspace.owner_id);
  const users = await User.find({ workspace_id: workspaceId }).sort({ created_at: 1 });

  return users.map((doc) => ({
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    role: doc.role,
    workspace_id: String(doc.workspace_id),
    is_owner: String(doc._id) === ownerId,
    created_at: doc.created_at,
  }));
}

/**
 * Update a member's role within the current workspace (owner cannot be demoted).
 */
export async function updateMemberRole(workspaceId, memberId, newRole) {
  if (!mongoose.Types.ObjectId.isValid(memberId)) {
    throw new AppError("Member not found in this workspace.", 404);
  }

  const workspace = await Workspace.findOne({ _id: workspaceId }, { owner_id: 1 });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }

  const ownerId = String(workspace.owner_id);
  if (memberId === ownerId && newRole !== "admin") {
    throw new AppError("Cannot demote the workspace owner.", 400);
  }

  // Filter strictly by `workspace_id` so an admin can never modify another college's user.
  const updated = await User.findOneAndUpdate(
    { _id: memberId, workspace_id: workspaceId },
    { $set: { role: newRole } },
    { new: true }
  );

  if (!updated) {
    throw new AppError("Member not found in this workspace.", 404);
  }

  return {
    id: String(updated._id),
    name: updated.name,
    email: updated.email,
    role: updated.role,
    workspace_id: String(updated.workspace_id),
    is_owner: String(updated._id) === ownerId,
    created_at: updated.created_at,
  };
}

/**
 * Remove a member from the current workspace (owner and self cannot be deleted).
 */
export async function removeMember(workspaceId, actorUserId, memberId) {
  if (!mongoose.Types.ObjectId.isValid(memberId)) {
    throw new AppError("Member not found in this workspace.", 404);
  }

  const workspace = await Workspace.findOne({ _id: workspaceId }, { owner_id: 1 });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }

  if (memberId === String(workspace.owner_id)) {
    throw new AppError("Cannot remove the workspace owner.", 400);
  }
  if (memberId === actorUserId) {
    throw new AppError("You cannot remove your own account here.", 400);
  }

  // Filter strictly by `workspace_id` to enforce tenant isolation.
  const result = await User.deleteOne({ _id: memberId, workspace_id: workspaceId });
  if (result.deletedCount === 0) {
    throw new AppError("Member not found in this workspace.", 404);
  }
}
