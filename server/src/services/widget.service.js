/**
 * Public embeddable chat widget service.
 *
 * Security rules from spec.md Section 5.10:
 * - Workspace `public_key` identifies the college ONLY; it NEVER grants staff access.
 * - Requests validate `Origin` (or `Referer` origin) against `workspace.settings.allowed_origins`.
 * - Guest sessions can ask RAG questions (strictly rate-limited) and cannot create
 *   tickets until they provide `guest_name` and `guest_email`.
 */

import mongoose from "mongoose";
import { env } from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { Ticket, serializeTicket } from "../models/Ticket.model.js";
import { defaultWorkspaceSettings, Workspace } from "../models/Workspace.model.js";
import { streamRagAnswer } from "./rag/generator.js";
import { retrieveRelevantChunks } from "./rag/retriever.js";

function extractOrigin(req) {
  const directOrigin = req.get("Origin");
  if (directOrigin) return directOrigin.trim().replace(/\/$/, "");

  const referer = req.get("Referer");
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      return "";
    }
  }
  return "";
}

/**
 * Look up workspace by `public_key` and enforce per-workspace `allowed_origins`.
 */
export async function resolveWidgetWorkspace(publicKey, req) {
  if (!publicKey) {
    throw new AppError("Missing widget public_key.", 400);
  }

  const workspace = await Workspace.findOne({ public_key: publicKey });
  if (!workspace) {
    throw new AppError("Invalid widget public key.", 404);
  }

  const settings = { ...defaultWorkspaceSettings(), ...(workspace.settings || {}) };
  const configuredOrigins = (settings.allowed_origins || []).map((o) =>
    String(o).trim().replace(/\/$/, "")
  );

  const reqOrigin = extractOrigin(req);
  if (configuredOrigins.length > 0) {
    const allowedSet = new Set([...configuredOrigins, ...env.allowedOriginsList]);
    if (reqOrigin && !allowedSet.has(reqOrigin)) {
      throw new AppError("Origin is not allowed to embed this widget.", 403);
    }
  }

  return { workspace, settings };
}

export async function getWidgetConfig(publicKey, req) {
  const { workspace, settings } = await resolveWidgetWorkspace(publicKey, req);
  return {
    workspace_name: workspace.name,
    assistant_name: settings.assistant_name,
    welcome_message: settings.welcome_message,
    brand_color: settings.brand_color,
  };
}

/**
 * Stream a guest RAG answer (strictly read-only KB retrieval; no internal tools/tickets).
 */
export async function streamWidgetChat({
  publicKey,
  req,
  message,
  history = [],
  emit,
  isDisconnected,
  deps = {},
}) {
  const { workspace, settings } = await resolveWidgetWorkspace(publicKey, req);
  const retrieveFn = deps.retrieveFn || retrieveRelevantChunks;
  const streamRagFn = deps.streamRagFn || streamRagAnswer;

  let chunks = [];
  try {
    chunks = await retrieveFn({ workspaceId: workspace._id, query: message });
  } catch {
    chunks = [];
  }

  const normalizedHistory = (history || []).slice(-6).map((m) => ({
    sender_type: m.role === "assistant" ? "ai" : "student",
    content: String(m.content || "").slice(0, 1000),
  }));

  const result = await streamRagFn({
    question: message,
    retrievedChunks: chunks,
    history: normalizedHistory,
    workspaceSettings: settings,
    onToken: async (token) => {
      if (!isDisconnected()) emit("token", { text: token });
    },
  });

  if (!isDisconnected()) {
    if (result.citations.length > 0) {
      emit("citations", { citations: result.citations });
    }
    emit("done", {
      confidence: result.confidence,
      low_confidence: result.lowConfidence,
      citations: result.citations,
    });
  }
}

/**
 * Create a support ticket from the widget ONLY after the guest supplies name & email.
 */
export async function createGuestTicket({ publicKey, req, payload }) {
  const { workspace } = await resolveWidgetWorkspace(publicKey, req);

  // Guest tickets use a deterministic placeholder creator ID + store guest contact details clearly.
  const guestCreatorId = new mongoose.Types.ObjectId();

  const ticket = await Ticket.create({
    workspace_id: workspace._id,
    created_by: guestCreatorId,
    type: "query",
    title: payload.title,
    description: `${payload.description}\n\n[Guest Contact: ${payload.guest_name} <${payload.guest_email}>]`,
    category: payload.category || "general",
    priority: "medium",
    sentiment: "neutral",
    status: "open",
    history: [
      {
        status: "open",
        note: `Created via embeddable widget by guest ${payload.guest_name} (${payload.guest_email})`,
        actor_id: null,
        actor_role: "guest",
        changed_at: new Date(),
      },
    ],
  });

  return serializeTicket(ticket);
}
