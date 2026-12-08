/**
 * Public embeddable widget routes (`/widget/config`, `/widget/chat`, `/widget/ticket`).
 */

import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";
import * as widgetService from "../services/widget.service.js";

const router = Router();

const guestChatLimiter = createRateLimiter({
  prefix: "widget-chat",
  limit: env.GUEST_CHAT_RATE_LIMIT_PER_MIN,
  windowSeconds: 60,
  keyFn: (req) => `${req.body?.public_key || "none"}:${req.ip || "unknown"}`,
});

const widgetChatSchema = z.object({
  public_key: z.string().trim().min(1),
  message: z.string().trim().min(1).max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1500),
      })
    )
    .max(10)
    .optional(),
});

const guestTicketSchema = z.object({
  public_key: z.string().trim().min(1),
  guest_name: z.string().trim().min(2, "Name is required").max(80),
  guest_email: z.string().trim().email("Valid email is required"),
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(5).max(1500),
  category: z.enum(["fees", "exams", "hostel", "bus", "certificates", "general"]).default("general"),
});

router.get(
  "/config",
  asyncHandler(async (req, res) => {
    const config = await widgetService.getWidgetConfig(req.query.public_key, req);
    res.status(200).json(config);
  })
);

router.post(
  "/chat",
  guestChatLimiter,
  validate(widgetChatSchema),
  async (req, res) => {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    res.write(": connected\n\n");

    let disconnected = false;
    res.on("close", () => {
      if (!res.writableEnded) disconnected = true;
    });

    const emit = (event, data) => {
      if (disconnected || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await widgetService.streamWidgetChat({
        publicKey: req.body.public_key,
        req,
        message: req.body.message,
        history: req.body.history,
        emit,
        isDisconnected: () => disconnected,
      });
    } catch (err) {
      emit("error", { error: err?.message || "Widget chat failed" });
    } finally {
      if (!res.writableEnded) res.end();
    }
  }
);

router.post(
  "/ticket",
  guestChatLimiter,
  validate(guestTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await widgetService.createGuestTicket({
      publicKey: req.body.public_key,
      req,
      payload: req.body,
    });
    res.status(201).json(ticket);
  })
);

export default router;
