/**
 * Streaming chat endpoint (`POST /chat` via Server-Sent Events).
 */

import { Router } from "express";
import { env } from "../config/env.js";
import { authenticate } from "../middleware/auth.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";
import { chatRequestSchema } from "../schemas/chat.schema.js";
import { handleChatTurn } from "../services/chat.service.js";
import { checkDailyQuota } from "../services/quota.service.js";

const router = Router();

const chatLimiter = createRateLimiter({
  prefix: "chat",
  limit: env.CHAT_RATE_LIMIT_PER_MIN,
  windowSeconds: 60,
  keyFn: (req) => `${req.user?.workspaceId}:${req.user?.id}`,
});

router.post(
  "/",
  authenticate,
  chatLimiter,
  validate(chatRequestSchema),
  async (req, res, next) => {
    try {
      await checkDailyQuota({
        workspaceId: req.user.workspaceId,
        userId: req.user.id,
      });
    } catch (err) {
      if (err?.retryAfter) {
        res.setHeader("Retry-After", String(err.retryAfter));
      }
      return next(err);
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    let disconnected = false;
    res.on("close", () => {
      if (!res.writableEnded) {
        disconnected = true;
      }
    });

    const emit = (event, data) => {
      if (disconnected || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await handleChatTurn({
        workspaceId: req.user.workspaceId,
        userId: req.user.id,
        userEmail: req.user.email,
        role: req.user.role,
        conversationId: req.body.conversation_id,
        message: req.body.message,
        emit,
        isDisconnected: () => disconnected,
      });
    } catch (err) {
      emit("error", { error: err?.message || "Chat streaming failed" });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
    return undefined;
  }
);

export default router;
