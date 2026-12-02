/**
 * Document upload, status polling, reindex, and delete routes.
 */

import { Router } from "express";
import multer from "multer";
import { env } from "../config/env.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import * as ingestionService from "../services/ingestion.service.js";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
    files: 10,
  },
});

router.use(authenticate);

router.post(
  "/",
  requireRole("admin"),
  upload.array("files", 10),
  asyncHandler(async (req, res) => {
    const docs = await ingestionService.uploadDocuments({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      files: req.files,
      category: req.body?.category,
      title: req.body?.title,
    });
    res.status(202).json({ documents: docs });
  })
);

router.get(
  "/",
  requireRole("admin", "agent"),
  asyncHandler(async (req, res) => {
    const docs = await ingestionService.listDocuments(req.user.workspaceId);
    res.status(200).json(docs);
  })
);

router.get(
  "/:id",
  requireRole("admin", "agent"),
  asyncHandler(async (req, res) => {
    const doc = await ingestionService.getDocumentById(req.user.workspaceId, req.params.id);
    res.status(200).json(doc);
  })
);

router.post(
  "/:id/reindex",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    const doc = await ingestionService.reindexDocument(req.user.workspaceId, req.params.id);
    res.status(202).json(doc);
  })
);

router.delete(
  "/:id",
  requireRole("admin"),
  asyncHandler(async (req, res) => {
    await ingestionService.deleteDocument(req.user.workspaceId, req.params.id);
    res.status(204).send();
  })
);

export default router;
