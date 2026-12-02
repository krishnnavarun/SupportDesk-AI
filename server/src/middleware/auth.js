/**
 * Authentication and Role-Based Access Control (RBAC) Express middleware.
 *
 * Critical Multi-Tenancy Rule:
 * `req.user.workspaceId` ALWAYS comes from the verified JWT (`payload.workspace_id`),
 * never from `req.body` or `req.params`. Every downstream database query must use
 * `req.user.workspaceId`.
 */

import mongoose from "mongoose";
import { User } from "../models/User.model.js";
import { verifyAccessToken } from "../utils/security.js";
import { AppError, asyncHandler } from "./errorHandler.js";

/**
 * Verify the `Authorization: Bearer <token>` header and attach `req.user`.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const authHeader = req.get("Authorization") || "";
  const [scheme, token] = authHeader.split(" ");

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    throw new AppError("Authentication credentials were not provided.", 401);
  }

  const payload = verifyAccessToken(token);
  const userId = payload.sub;
  const workspaceId = payload.workspace_id;

  if (
    !mongoose.Types.ObjectId.isValid(userId) ||
    !mongoose.Types.ObjectId.isValid(workspaceId)
  ) {
    throw new AppError("Invalid authentication token.", 401);
  }

  // Query by BOTH `_id` and `workspace_id` from the verified JWT.
  const user = await User.findOne({ _id: userId, workspace_id: workspaceId });
  if (!user) {
    throw new AppError("User account not found.", 401);
  }

  req.user = {
    id: String(user._id),
    workspaceId: String(workspaceId),
    role: user.role,
    name: user.name,
    email: user.email,
  };

  next();
});

/**
 * Restrict a route to specific roles (e.g., `requireRole("admin")` or `requireRole("admin", "agent")`).
 * Must be placed AFTER `authenticate`.
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError("Authentication required.", 401));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError("You do not have permission to perform this action.", 403)
      );
    }
    return next();
  };
}
