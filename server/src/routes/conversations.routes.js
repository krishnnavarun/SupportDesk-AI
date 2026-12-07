/**
 * Conversation history & message rating routes.
 * Note: Apply `authenticate` per-route (not `router.use`) because this router is
 * mounted at root `/` and must not intercept unrelated routes before `notFoundHandler`.
 */

import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validate } from "../middleware/validate.js";
import { rateMessageSchema } from "../schemas/chat.schema.js";
import * as chatService from "../services/chat.service.js";

const router = Router();

router.get(
  "/conversations",
  authenticate,
  asyncHandler(async (req, res) => {
    const list = await chatService.listConversations({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      role: req.user.role,
    });
    res.status(200).json(list);
  })
);

router.get(
  "/conversations/:id",
  authenticate,
  asyncHandler(async (req, res) => {
    const detail = await chatService.getConversationWithMessages({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      role: req.user.role,
      conversationId: req.params.id,
    });
    res.status(200).json(detail);
  })
);

router.post(
  "/conversations/:id/escalate",
  authenticate,
  asyncHandler(async (req, res) => {
    const result = await chatService.escalateConversation({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      role: req.user.role,
      conversationId: req.params.id,
    });
    res.status(200).json(result);
  })
);

router.post(
  "/messages/:id/rating",
  authenticate,
  validate(rateMessageSchema),
  asyncHandler(async (req, res) => {
    const updated = await chatService.rateMessage({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      role: req.user.role,
      messageId: req.params.id,
      score: req.body.score,
      comment: req.body.comment,
    });
    res.status(200).json(updated);
  })
);

export default router;
