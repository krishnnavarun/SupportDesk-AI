/**
 * Staff Inbox and Handover routes (`/inbox`, `/conversations/:id/claim|release|resolve|messages|draft`).
 * Note: Apply `authenticate` per-route because this router mounts at `/`.
 */

import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validate } from "../middleware/validate.js";
import { agentReplySchema } from "../schemas/ticket.schema.js";
import * as handoverService from "../services/handover.service.js";

const router = Router();

router.get(
  "/inbox",
  authenticate,
  requireRole("agent", "admin"),
  asyncHandler(async (req, res) => {
    const items = await handoverService.listInboxConversations({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      status: req.query.status,
      assignee: req.query.assignee,
      priority: req.query.priority,
    });
    res.status(200).json(items);
  })
);

router.post(
  "/conversations/:id/claim",
  authenticate,
  requireRole("agent", "admin"),
  asyncHandler(async (req, res) => {
    const result = await handoverService.claimConversation({
      workspaceId: req.user.workspaceId,
      agentId: req.user.id,
      agentName: req.user.name,
      conversationId: req.params.id,
    });
    res.status(200).json(result);
  })
);

router.post(
  "/conversations/:id/release",
  authenticate,
  requireRole("agent", "admin"),
  asyncHandler(async (req, res) => {
    const result = await handoverService.releaseConversation({
      workspaceId: req.user.workspaceId,
      agentId: req.user.id,
      agentName: req.user.name,
      conversationId: req.params.id,
    });
    res.status(200).json(result);
  })
);

router.post(
  "/conversations/:id/resolve",
  authenticate,
  requireRole("agent", "admin"),
  asyncHandler(async (req, res) => {
    const result = await handoverService.resolveConversation({
      workspaceId: req.user.workspaceId,
      agentId: req.user.id,
      agentName: req.user.name,
      conversationId: req.params.id,
    });
    res.status(200).json(result);
  })
);

router.post(
  "/conversations/:id/messages",
  authenticate,
  requireRole("agent", "admin"),
  validate(agentReplySchema),
  asyncHandler(async (req, res) => {
    const msg = await handoverService.sendAgentReply({
      workspaceId: req.user.workspaceId,
      agentId: req.user.id,
      conversationId: req.params.id,
      content: req.body.content,
      draftId: req.body.draft_id,
    });
    res.status(201).json(msg);
  })
);

router.post(
  "/conversations/:id/draft",
  authenticate,
  requireRole("agent", "admin"),
  asyncHandler(async (req, res) => {
    const draft = await handoverService.generateAgentDraft({
      workspaceId: req.user.workspaceId,
      agentId: req.user.id,
      conversationId: req.params.id,
    });
    res.status(201).json(draft);
  })
);

export default router;
