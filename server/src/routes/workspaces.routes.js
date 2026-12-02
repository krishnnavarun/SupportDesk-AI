/**
 * Workspace routes: settings, join code, public key, and admin member management.
 */

import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validate } from "../middleware/validate.js";
import {
  memberRoleUpdateSchema,
  workspaceUpdateSchema,
} from "../schemas/workspace.schema.js";
import * as workspaceService from "../services/workspace.service.js";

const router = Router();

// Every workspace route requires a valid access token (`workspaceId` comes from JWT).
router.use(authenticate);

router.get(
  "/me",
  asyncHandler(async (req, res) => {
    const workspace = await workspaceService.getWorkspaceById(req.user.workspaceId);
    res.status(200).json(workspace);
  })
);

router.patch(
  "/me",
  requireRole("admin"),
  validate(workspaceUpdateSchema),
  asyncHandler(async (req, res) => {
    const workspace = await workspaceService.updateWorkspace(req.user.workspaceId, req.body);
    res.status(200).json(workspace);
  })
);

router.get(
  "/members",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const members = await workspaceService.listMembers(req.user.workspaceId);
    res.status(200).json(members);
  })
);

router.patch(
  "/members/:id/role",
  requireRole("admin"),
  validate(memberRoleUpdateSchema),
  asyncHandler(async (req, res) => {
    const member = await workspaceService.updateMemberRole(
      req.user.workspaceId,
      req.params.id,
      req.body.role
    );
    res.status(200).json(member);
  })
);

router.delete(
  "/members/:id",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    await workspaceService.removeMember(
      req.user.workspaceId,
      req.user.id,
      req.params.id
    );
    res.status(204).send();
  })
);

export default router;
