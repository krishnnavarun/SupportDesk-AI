/**
 * Zod validation schemas for chat and message rating endpoints.
 */

import { z } from "zod";

export const chatRequestSchema = z.object({
  conversation_id: z.string().trim().min(1).optional(),
  message: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(2000, "Message cannot exceed 2000 characters"),
});

export const rateMessageSchema = z.object({
  score: z.enum(["up", "down"]),
  comment: z.string().trim().max(500).optional(),
});
