/**
 * Business logic for registration, login, JWT refresh rotation, logout, and `/auth/me`.
 */

import crypto from "node:crypto";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { Usage } from "../models/Usage.model.js";
import { serializeUser, User } from "../models/User.model.js";
import {
  defaultWorkspaceSettings,
  serializeWorkspace,
  Workspace,
} from "../models/Workspace.model.js";
import {
  createAccessToken,
  createRefreshToken,
  hashPassword,
  hashToken,
  verifyPassword,
  verifyRefreshToken,
  verifyTokenHash,
} from "../utils/security.js";

function slugify(text) {
  const cleaned = text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "college";
}

async function generateUniqueSlug(workspaceName) {
  const base = slugify(workspaceName).slice(0, 48);
  let candidate = base;
  for (let i = 0; i < 5; i += 1) {
    const existing = await Workspace.findOne({ slug: candidate }, { _id: 1 });
    if (!existing) return candidate;
    candidate = `${base}-${crypto.randomBytes(2).toString("hex")}`;
  }
  return `${base}-${crypto.randomBytes(4).toString("hex")}`;
}

/**
 * Register a new user: creates a workspace (admin) OR joins an existing one (student).
 */
export async function registerUser(payload) {
  const existingUser = await User.findOne({ email: payload.email }, { _id: 1 });
  if (existingUser) {
    throw new AppError("An account with this email already exists.", 409);
  }

  const userId = new mongoose.Types.ObjectId();
  let workspace;
  let createdWorkspace = false;
  let role;

  if (payload.workspace_name) {
    const workspaceId = new mongoose.Types.ObjectId();
    workspace = await Workspace.create({
      _id: workspaceId,
      name: payload.workspace_name.trim(),
      slug: await generateUniqueSlug(payload.workspace_name),
      public_key: `pk_${crypto.randomBytes(16).toString("base64url")}`,
      owner_id: userId,
      settings: defaultWorkspaceSettings(),
    });
    createdWorkspace = true;
    role = "admin";
  } else {
    workspace = await Workspace.findOne({ slug: payload.workspace_slug });
    if (!workspace) {
      throw new AppError("Workspace not found for the provided join code.", 404);
    }
    role = "student";
  }

  const accessToken = createAccessToken(userId, workspace._id, role);
  const refreshToken = createRefreshToken(userId, workspace._id);
  const passwordHash = await hashPassword(payload.password);

  let user;
  try {
    user = await User.create({
      _id: userId,
      name: payload.name,
      email: payload.email,
      password_hash: passwordHash,
      role,
      workspace_id: workspace._id,
      refresh_token_hash: hashToken(refreshToken),
    });
  } catch (err) {
    if (createdWorkspace) {
      await Workspace.deleteOne({ _id: workspace._id });
    }
    if (err?.code === 11000) {
      throw new AppError("An account with this email already exists.", 409);
    }
    throw err;
  }

  return {
    authData: {
      access_token: accessToken,
      token_type: "bearer",
      user: serializeUser(user),
      workspace: serializeWorkspace(workspace),
    },
    refreshToken,
  };
}

/**
 * Authenticate an existing user with email + password.
 */
export async function loginUser(payload) {
  const user = await User.findOne({ email: payload.email });
  const isValid = user && (await verifyPassword(payload.password, user.password_hash));

  // Always return the same generic error so attackers cannot guess registered emails.
  if (!isValid) {
    throw new AppError("Invalid email or password.", 401);
  }

  const workspace = await Workspace.findOne({ _id: user.workspace_id });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }

  const accessToken = createAccessToken(user._id, user.workspace_id, user.role);
  const refreshToken = createRefreshToken(user._id, user.workspace_id);

  await User.updateOne(
    { _id: user._id, workspace_id: user.workspace_id },
    { $set: { refresh_token_hash: hashToken(refreshToken) } }
  );

  return {
    authData: {
      access_token: accessToken,
      token_type: "bearer",
      user: serializeUser(user),
      workspace: serializeWorkspace(workspace),
    },
    refreshToken,
  };
}

/**
 * Rotate a single-use refresh token and revoke the session if token reuse is detected.
 */
export async function refreshSession(rawRefreshToken) {
  if (!rawRefreshToken) {
    throw new AppError("Refresh token missing.", 401);
  }

  const payload = verifyRefreshToken(rawRefreshToken);
  if (
    !mongoose.Types.ObjectId.isValid(payload.sub) ||
    !mongoose.Types.ObjectId.isValid(payload.workspace_id)
  ) {
    throw new AppError("Invalid refresh token.", 401);
  }

  const user = await User.findOne({
    _id: payload.sub,
    workspace_id: payload.workspace_id,
  });
  if (!user) {
    throw new AppError("Invalid refresh token.", 401);
  }

  const storedHash = user.refresh_token_hash;
  if (!verifyTokenHash(rawRefreshToken, storedHash)) {
    // Reuse or already-logged-out token detected: revoke active session immediately.
    await User.updateOne(
      { _id: user._id, workspace_id: user.workspace_id },
      { $set: { refresh_token_hash: null } }
    );
    throw new AppError("Refresh token is invalid or has already been used.", 401);
  }

  const newAccessToken = createAccessToken(user._id, user.workspace_id, user.role);
  const newRefreshToken = createRefreshToken(user._id, user.workspace_id);
  const newHash = hashToken(newRefreshToken);

  // Atomic check-and-swap ensures two concurrent refresh calls cannot both succeed.
  const updatedUser = await User.findOneAndUpdate(
    {
      _id: user._id,
      workspace_id: user.workspace_id,
      refresh_token_hash: storedHash,
    },
    { $set: { refresh_token_hash: newHash } },
    { new: true }
  );

  if (!updatedUser) {
    await User.updateOne(
      { _id: user._id, workspace_id: user.workspace_id },
      { $set: { refresh_token_hash: null } }
    );
    throw new AppError("Refresh token is invalid or has already been used.", 401);
  }

  const workspace = await Workspace.findOne({ _id: user.workspace_id });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }

  return {
    authData: {
      access_token: newAccessToken,
      token_type: "bearer",
      user: serializeUser(updatedUser),
      workspace: serializeWorkspace(workspace),
    },
    refreshToken: newRefreshToken,
  };
}

/**
 * Invalidate the active refresh token in MongoDB on logout.
 */
export async function logoutUser(rawRefreshToken) {
  if (!rawRefreshToken) return;

  let payload;
  try {
    payload = verifyRefreshToken(rawRefreshToken);
  } catch {
    return;
  }

  if (
    mongoose.Types.ObjectId.isValid(payload.sub) &&
    mongoose.Types.ObjectId.isValid(payload.workspace_id)
  ) {
    await User.updateOne(
      { _id: payload.sub, workspace_id: payload.workspace_id },
      { $set: { refresh_token_hash: null } }
    );
  }
}

/**
 * Fetch the current user profile, workspace, and remaining daily message quota.
 */
export async function getMeProfile(currentUser) {
  const [user, workspace] = await Promise.all([
    User.findOne({ _id: currentUser.id, workspace_id: currentUser.workspaceId }),
    Workspace.findOne({ _id: currentUser.workspaceId }),
  ]);

  if (!user || !workspace) {
    throw new AppError("Account or workspace not found.", 404);
  }

  const todayUtc = new Date().toISOString().slice(0, 10);
  const usage = await Usage.findOne({
    workspace_id: currentUser.workspaceId,
    user_id: currentUser.id,
    date: todayUtc,
  });

  const usedToday = usage ? Number(usage.message_count || 0) : 0;
  const dailyLimit = env.DAILY_USER_QUOTA;

  return {
    user: serializeUser(user),
    workspace: serializeWorkspace(workspace),
    quota: {
      daily_limit: dailyLimit,
      used_today: usedToday,
      remaining_today: Math.max(0, dailyLimit - usedToday),
    },
  };
}
