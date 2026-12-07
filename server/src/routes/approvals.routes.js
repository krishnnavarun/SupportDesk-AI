/**
 * Human-in-the-loop (HITL) approval routes (`/approvals/*`).
 */

import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validate } from "../middleware/validate.js";
import { approvalDecisionSchema } from "../schemas/ticket.schema.js";
import * as approvalService from "../services/approval.service.js";

const router = Router();

router.use(authenticate);
router.use(requireRole("agent", "admin"));

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const list = await approvalService.listApprovals({
      workspaceId: req.user.workspaceId,
      status: req.query.status || "pending",
    });
    res.status(200).json(list);
  })
);

router.post(
  "/:id/approve",
  validate(approvalDecisionSchema),
  asyncHandler(async (req, res) => {
    const approval = await approvalService.approveAction({
      workspaceId: req.user.workspaceId,
      staffId: req.user.id,
      staffName: req.user.name,
      approvalId: req.params.id,
      note: req.body?.note,
    });
    res.status(200).json(approval);
  })
);

router.post(
  "/:id/reject",
  validate(approvalDecisionSchema),
  asyncHandler(async (req, res) => {
    const approval = await approvalService.rejectAction({
      workspaceId: req.user.workspaceId,
      staffId: req.user.id,
      staffName: req.user.name,
      approvalId: req.params.id,
      note: req.body?.note,
    });
    res.status(200).json(approval);
  })
);

export default router;
