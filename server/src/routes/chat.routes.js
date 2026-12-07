/**
 * Streaming chat endpoint (`POST /chat` via Server-Sent Events).
 */

import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { chatRequestSchema } from "../schemas/chat.schema.js";
import { handleChatTurn } from "../services/chat.service.js";

const router = Router();

router.post("/", authenticate, validate(chatRequestSchema), async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  // Send an initial SSE comment so the browser starts reading immediately.
  res.write(": connected\n\n");

  let disconnected = false;
  // IMPORTANT: Listen on `res.on("close")`, NOT `req.on("close")`!
  // In Node 20+, `req.on("close")` fires as soon as `express.json()` finishes
  // reading the POST body, whereas `res.on("close")` before `writableEnded`
  // means the browser genuinely closed the connection early.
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
});

export default router;
