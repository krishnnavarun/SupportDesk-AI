/**
 * Per-user and per-workspace daily message & token quota enforcement (`usage` collection).
 */

import { env } from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { Usage } from "../models/Usage.model.js";

function todayUtcDate() {
  return new Date().toISOString().slice(0, 10);
}

function secondsUntilUtcMidnight() {
  const now = new Date();
  const nextMidnight = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)
  );
  return Math.max(60, Math.ceil((nextMidnight.getTime() - now.getTime()) / 1000));
}

export function estimateTokens(textA = "", textB = "") {
  const totalChars = String(textA).length + String(textB).length;
  return Math.max(1, Math.ceil(totalChars / 4));
}

/**
 * Enforce both per-user daily limit and per-workspace daily limit.
 * Throws a 429 error (with retry_after_seconds) if either quota is exhausted.
 */
export async function checkDailyQuota({ workspaceId, userId }) {
  const date = todayUtcDate();

  const [userUsage, workspaceUsages] = await Promise.all([
    Usage.findOne({ workspace_id: workspaceId, user_id: userId, date }),
    Usage.find({ workspace_id: workspaceId, date }),
  ]);

  const userUsed = Number(userUsage?.message_count || 0);
  if (userUsed >= env.DAILY_USER_QUOTA) {
    const retryAfter = secondsUntilUtcMidnight();
    const err = new AppError("Daily user message quota exceeded.", 429, {
      retry_after_seconds: retryAfter,
      daily_limit: env.DAILY_USER_QUOTA,
    });
    err.retryAfter = retryAfter;
    throw err;
  }

  const workspaceUsed = (workspaceUsages || []).reduce(
    (sum, doc) => sum + Number(doc.message_count || 0),
    0
  );
  if (workspaceUsed >= env.DAILY_WORKSPACE_QUOTA) {
    const retryAfter = secondsUntilUtcMidnight();
    const err = new AppError("Workspace daily message quota exceeded.", 429, {
      retry_after_seconds: retryAfter,
      workspace_daily_limit: env.DAILY_WORKSPACE_QUOTA,
    });
    err.retryAfter = retryAfter;
    throw err;
  }
}

/**
 * Increment daily message_count (+1) and token_estimate for this user & workspace.
 */
export async function recordUsage({ workspaceId, userId, tokens = 0 }) {
  const date = todayUtcDate();
  const existing = await Usage.findOne({ workspace_id: workspaceId, user_id: userId, date });

  if (!existing) {
    try {
      await Usage.create({
        workspace_id: workspaceId,
        user_id: userId,
        date,
        message_count: 1,
        token_estimate: tokens,
      });
      return;
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }

  await Usage.findOneAndUpdate(
    { workspace_id: workspaceId, user_id: userId, date },
    {
      $inc: {
        message_count: 1,
        token_estimate: tokens,
      },
    },
    { upsert: true, new: true }
  );
}
