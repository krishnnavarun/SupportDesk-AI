/**
 * Structured ticket classification using LangChain `.withStructuredOutput(zodSchema)`.
 *
 * Spec Section 5.5:
 * Ticket classification (`category`, `priority`, `sentiment`, `summary`) must be
 * validated against a schema, retried once on a parse failure, and fall back to
 * safe defaults if parsing still fails.
 */

import { z } from "zod";
import { logger } from "../../config/logger.js";
import { createChatModel } from "../rag/generator.js";

export const ticketClassificationSchema = z.object({
  category: z.enum(["fees", "exams", "hostel", "bus", "certificates", "general"]),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  sentiment: z.enum(["positive", "neutral", "negative", "frustrated"]),
  summary: z.string().min(3).max(200),
});

export function defaultClassification(title) {
  return {
    category: "general",
    priority: "medium",
    sentiment: "neutral",
    summary: String(title || "Support request").slice(0, 200),
  };
}

/**
 * Classify a support ticket with Zod structured output (1 retry + safe defaults fallback).
 */
export async function classifyTicket({ title, description, chatModel = null }) {
  const prompt = `Classify this college student support request:
Title: ${title}
Description: ${description}`;

  let structuredModel;
  try {
    const baseModel = chatModel || createChatModel({ streaming: false });
    structuredModel = baseModel.withStructuredOutput(ticketClassificationSchema, {
      name: "classify_ticket",
    });
  } catch (err) {
    logger.warn("Structured classifier unavailable; using safe defaults", {
      error: err.message,
    });
    return defaultClassification(title);
  }

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const raw = await structuredModel.invoke(prompt, {
        signal: AbortSignal.timeout(12000),
      });
      return ticketClassificationSchema.parse(raw);
    } catch (err) {
      logger.warn("Structured ticket classification attempt failed", {
        attempt,
        error: err.message,
      });
    }
  }

  return defaultClassification(title);
}
