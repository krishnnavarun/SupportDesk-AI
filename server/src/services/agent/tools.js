/**
 * LangChain.js tools bound strictly to server-verified `workspaceId` and `userId`.
 *
 * Security rule from spec.md Section 5.5:
 * Tools NEVER accept `workspace_id` or `user_id` from LLM output—they read them
 * only from the server closure context passed to `createAgentTools(...)`.
 */

import { tool } from "@langchain/core/tools";
import mongoose from "mongoose";
import { z } from "zod";
import { Approval } from "../../models/Approval.model.js";
import { Ticket } from "../../models/Ticket.model.js";
import { publishWsEvent } from "../../ws/wsServer.js";
import { retrieveRelevantChunks } from "../rag/retriever.js";
import { classifyTicket } from "./structured.js";

function matchesSensitiveAction(text, sensitiveActions = []) {
  const normalized = String(text || "").toLowerCase().replace(/[_-]+/g, " ");
  return sensitiveActions.find((action) => {
    const cleanAction = String(action || "").toLowerCase().replace(/[_-]+/g, " ").trim();
    return cleanAction && normalized.includes(cleanAction);
  });
}

/**
 * Create the 5 tenant-scoped tools for a single student chat turn.
 */
export function createAgentTools({
  workspaceId,
  userId,
  role,
  conversationId,
  sensitiveActions = [],
  collectedChunks,
  turnState,
  deps = {},
}) {
  const retrieveFn = deps.retrieveFn || retrieveRelevantChunks;
  const classifyFn = deps.classifyFn || classifyTicket;

  const kbSearchTool = tool(
    async ({ query }) => {
      const chunks = await retrieveFn({ workspaceId, query });
      if (!chunks || chunks.length === 0) {
        return "No matching excerpts found in the college knowledge base.";
      }

      const startIdx = collectedChunks.length;
      collectedChunks.push(...chunks);

      return chunks
        .map(
          (c, i) =>
            `[${startIdx + i + 1}] Source: ${c.source_title} (Page ${c.page ?? 1})\n${c.text}`
        )
        .join("\n\n---\n\n");
    },
    {
      name: "kb_search",
      description:
        "Search the college's uploaded official documents (fees, exams, hostel, bus timings, certificates). Always use this before answering factual campus questions.",
      schema: z.object({
        query: z.string().min(2).describe("Search query describing what the student asked"),
      }),
    }
  );

  const lookupRequestTool = tool(
    async ({ request_id }) => {
      const filter = { workspace_id: workspaceId, created_by: userId };
      if (request_id) {
        if (!mongoose.Types.ObjectId.isValid(request_id)) {
          return "No matching ticket found for that request ID.";
        }
        filter._id = request_id;
      }

      const tickets = await Ticket.find(filter).sort({ created_at: -1 });
      if (!tickets || tickets.length === 0) {
        return "You have no open or past support tickets/requests.";
      }

      return JSON.stringify(
        tickets.slice(0, 10).map((t) => ({
          ticket_id: String(t._id),
          title: t.title,
          type: t.type,
          category: t.category,
          priority: t.priority,
          status: t.status,
          updated_at: t.updated_at,
        }))
      );
    },
    {
      name: "lookup_request",
      description: "Look up the current student's own service requests and support tickets.",
      schema: z.object({
        request_id: z
          .string()
          .optional()
          .describe("Optional specific ticket/request ID to filter by"),
      }),
    }
  );

  const createTicketTool = tool(
    async ({ title, description, category, priority, type }) => {
      // Enforce HITL: sensitive actions must go through `request_approval`, never direct execution.
      const matchedSensitive = matchesSensitiveAction(`${title} ${description}`, sensitiveActions);
      if (matchedSensitive) {
        return `Action "${matchedSensitive}" is a sensitive action requiring staff approval. Please call the request_approval tool instead of creating a normal ticket directly.`;
      }

      const classified = await classifyFn({ title, description });
      const ticket = await Ticket.create({
        workspace_id: workspaceId,
        created_by: userId,
        conversation_id: conversationId,
        type: type || "query",
        title,
        description,
        category: category || classified.category,
        priority: priority || classified.priority,
        sentiment: classified.sentiment,
        status: "open",
        history: [
          {
            status: "open",
            note: classified.summary,
            actor_id: userId,
            actor_role: role,
            changed_at: new Date(),
          },
        ],
      });

      return JSON.stringify({
        ticket_id: String(ticket._id),
        status: ticket.status,
        category: ticket.category,
        priority: ticket.priority,
        sentiment: ticket.sentiment,
      });
    },
    {
      name: "create_ticket",
      description:
        "Create a support ticket when the answer is not in college documents or the student wants staff follow-up (not for sensitive actions that require approval).",
      schema: z.object({
        title: z.string().min(3).max(150),
        description: z.string().min(5).max(1500),
        category: z.enum(["fees", "exams", "hostel", "bus", "certificates", "general"]).optional(),
        priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
        type: z.enum(["query", "service_request"]).optional(),
      }),
    }
  );

  const getTicketStatusTool = tool(
    async ({ ticket_id }) => {
      if (!mongoose.Types.ObjectId.isValid(ticket_id)) {
        return "Ticket not found.";
      }

      // Students can only view their own tickets; staff can view any ticket in the same workspace.
      const filter =
        role === "student"
          ? { _id: ticket_id, workspace_id: workspaceId, created_by: userId }
          : { _id: ticket_id, workspace_id: workspaceId };

      const ticket = await Ticket.findOne(filter);
      if (!ticket) {
        return "Ticket not found.";
      }

      const latestUpdate =
        ticket.history && ticket.history.length > 0
          ? ticket.history[ticket.history.length - 1]
          : null;

      return JSON.stringify({
        ticket_id: String(ticket._id),
        title: ticket.title,
        status: ticket.status,
        priority: ticket.priority,
        latest_update: latestUpdate,
      });
    },
    {
      name: "get_ticket_status",
      description: "Get the current status and latest update for a specific ticket ID.",
      schema: z.object({
        ticket_id: z.string().min(1),
      }),
    }
  );

  const requestApprovalTool = tool(
    async ({ action, arguments: actionArgs, reason }) => {
      const classified = await classifyFn({ title: action, description: reason });

      const ticket = await Ticket.create({
        workspace_id: workspaceId,
        created_by: userId,
        conversation_id: conversationId,
        type: "service_request",
        title: `Approval requested: ${action}`,
        description: reason,
        category: classified.category,
        priority: classified.priority,
        sentiment: classified.sentiment,
        status: "waiting_approval",
        history: [
          {
            status: "waiting_approval",
            note: `Awaiting staff approval for "${action}"`,
            actor_id: null,
            actor_role: "ai",
            changed_at: new Date(),
          },
        ],
      });

      const approval = await Approval.create({
        workspace_id: workspaceId,
        ticket_id: ticket._id,
        conversation_id: conversationId,
        action: {
          name: action,
          arguments: actionArgs || {},
        },
        reason,
        requested_by: "ai",
        status: "pending",
      });

      const approvalPayload = {
        approval_id: String(approval._id),
        ticket_id: String(ticket._id),
        action,
        status: "pending",
      };
      turnState.approvalRequired = approvalPayload;

      await publishWsEvent({
        room: `staff:${workspaceId}`,
        event: "approval_requested",
        data: approvalPayload,
      });

      return JSON.stringify({
        ...approvalPayload,
        message: "Approval request submitted to staff. Inform the student it is awaiting staff approval.",
      });
    },
    {
      name: "request_approval",
      description:
        "Pause a sensitive action (such as fee refund, certificate issuance, or hostel change) and request human staff approval before it can run.",
      schema: z.object({
        action: z.string().min(2).describe("Sensitive action name, e.g. fee_refund"),
        arguments: z.record(z.any()).optional().describe("Action details like reason or amount"),
        reason: z.string().min(3).describe("Why the student is requesting this sensitive action"),
      }),
    }
  );

  return [
    kbSearchTool,
    lookupRequestTool,
    createTicketTool,
    getTicketStatusTool,
    requestApprovalTool,
  ];
}
