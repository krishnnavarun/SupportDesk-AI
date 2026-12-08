/**
 * Admin analytics routes (`/analytics/summary`).
 */

import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import * as analyticsService from "../services/analytics.service.js";

const router = Router();

router.get(
  "/summary",
  authenticate,
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const range = ["7d", "30d", "90d"].includes(req.query.range) ? req.query.range : "7d";
    const summary = await analyticsService.getAnalyticsSummary({
      workspaceId: req.user.workspaceId,
      range,
    });
    res.status(200).json(summary);
  })
);

export default router;
