/**
 * AI-to-Human handover finite state machine, Staff Inbox queries, live agent replies,
 * and AI-drafted reply generation.
 */

import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { AppError } from "../middleware/errorHandler.js";
import { Conversation, serializeConversation } from "../models/Conversation.model.js";
import { Message, serializeMessage } from "../models/Message.model.js";
import { Ticket } from "../models/Ticket.model.js";
import { User } from "../models/User.model.js";
import { Workspace } from "../models/Workspace.model.js";
import { publishWsEvent } from "../ws/wsServer.js";
import { createChatModel, formatContextBlock } from "./rag/generator.js";
import { retrieveRelevantChunks } from "./rag/retriever.js";

/**
 * Valid transitions enforced by the handover state machine:
 *   ai            -> waiting_human | human | resolved
 *   waiting_human -> human | ai | resolved
 *   human         -> ai | resolved
 *   resolved      -> ai
 */
export const ALLOWED_TRANSITIONS = {
  ai: new Set(["waiting_human", "human", "resolved"]),
  waiting_human: new Set(["human", "ai", "resolved"]),
  human: new Set(["ai", "resolved"]),
  resolved: new Set(["ai"]),
};

export function assertValidTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return;
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed || !allowed.has(toStatus)) {
    throw new AppError(
      `Invalid conversation transition from "${fromStatus}" to "${toStatus}".`,
      400
    );
  }
}

async function notifyConversationAndStudent(workspaceId, conversation, event, data) {
  await Promise.all([
    publishWsEvent({ room: `staff:${workspaceId}`, event, data }),
    publishWsEvent({
      room: `conv:${workspaceId}:${conversation._id}`,
      event,
      data,
    }),
    publishWsEvent({
      room: `user:${workspaceId}:${conversation.user_id}`,
      event,
      data,
    }),
  ]);
}

/**
 * List workspace conversations for the Staff Inbox, filtered by status, assignee, or priority.
 */
export async function listInboxConversations({
  workspaceId,
  userId,
  status,
  assignee,
  priority,
}) {
  const filter = { workspace_id: workspaceId };
  if (status && status !== "all") {
    if (status === "mine") {
      filter.assigned_agent_id = userId;
    } else {
      filter.status = status;
    }
  }
  if (assignee === "mine") {
    filter.assigned_agent_id = userId;
  } else if (assignee && mongoose.Types.ObjectId.isValid(assignee)) {
    filter.assigned_agent_id = assignee;
  }

  const conversations = await Conversation.find(filter).sort({ last_message_at: -1 });
  if (conversations.length === 0) return [];

  // Enrich with student names and linked ticket priority cleanly.
  const users = await User.find({ workspace_id: workspaceId }, { name: 1, email: 1, role: 1 });
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  const tickets = await Ticket.find({ workspace_id: workspaceId }).sort({ created_at: -1 });
  const ticketByConv = new Map();
  for (const t of tickets) {
    if (t.conversation_id) {
      const key = String(t.conversation_id);
      if (!ticketByConv.has(key)) ticketByConv.set(key, t);
    }
  }

  let items = conversations.map((conv) => {
    const base = serializeConversation(conv);
    const student = userMap.get(base.user_id);
    const agent = base.assigned_agent_id ? userMap.get(base.assigned_agent_id) : null;
    const linkedTicket = ticketByConv.get(base.id);

    return {
      ...base,
      student: student ? { id: String(student._id), name: student.name, email: student.email } : null,
      assigned_agent: agent ? { id: String(agent._id), name: agent.name } : null,
      priority: linkedTicket?.priority || "medium",
      linked_ticket_id: linkedTicket ? String(linkedTicket._id) : null,
    };
  });

  if (priority && priority !== "all") {
    items = items.filter((item) => item.priority === priority);
  }

  return items;
}

/**
 * Staff claims a conversation -> status becomes `human` and AI pauses.
 */
export async function claimConversation({ workspaceId, agentId, agentName, conversationId }) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError("Conversation not found.", 404);
  }

  const conv = await Conversation.findOne({ _id: conversationId, workspace_id: workspaceId });
  if (!conv) {
    throw new AppError("Conversation not found.", 404);
  }

  assertValidTransition(conv.status, "human");

  const updated = await Conversation.findOneAndUpdate(
    { _id: conv._id, workspace_id: workspaceId },
    {
      $set: {
        status: "human",
        assigned_agent_id: agentId,
        unread_count: 0,
        last_message_at: new Date(),
      },
    },
    { new: true }
  );

  const sysMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conv._id,
    sender_type: "system",
    sender_id: agentId,
    content: `${agentName} joined the conversation.`,
  });

  const serializedConv = serializeConversation(updated);
  const serializedMsg = serializeMessage(sysMsg);

  await notifyConversationAndStudent(workspaceId, updated, "conversation_updated", serializedConv);
  await notifyConversationAndStudent(workspaceId, updated, "new_message", serializedMsg);

  return { conversation: serializedConv, system_message: serializedMsg };
}

/**
 * Staff releases a conversation back to `ai`.
 */
export async function releaseConversation({ workspaceId, agentId, agentName, conversationId }) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError("Conversation not found.", 404);
  }

  const conv = await Conversation.findOne({ _id: conversationId, workspace_id: workspaceId });
  if (!conv) {
    throw new AppError("Conversation not found.", 404);
  }

  assertValidTransition(conv.status, "ai");

  const updated = await Conversation.findOneAndUpdate(
    { _id: conv._id, workspace_id: workspaceId },
    {
      $set: {
        status: "ai",
        assigned_agent_id: null,
        unread_count: 0,
        last_message_at: new Date(),
      },
    },
    { new: true }
  );

  const sysMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conv._id,
    sender_type: "system",
    sender_id: agentId,
    content: `${agentName} handed the conversation back to the AI assistant.`,
  });

  const serializedConv = serializeConversation(updated);
  const serializedMsg = serializeMessage(sysMsg);

  await notifyConversationAndStudent(workspaceId, updated, "conversation_updated", serializedConv);
  await notifyConversationAndStudent(workspaceId, updated, "new_message", serializedMsg);

  return { conversation: serializedConv, system_message: serializedMsg };
}

/**
 * Staff marks a conversation `resolved`.
 */
export async function resolveConversation({ workspaceId, agentId, agentName, conversationId }) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError("Conversation not found.", 404);
  }

  const conv = await Conversation.findOne({ _id: conversationId, workspace_id: workspaceId });
  if (!conv) {
    throw new AppError("Conversation not found.", 404);
  }

  assertValidTransition(conv.status, "resolved");

  const updated = await Conversation.findOneAndUpdate(
    { _id: conv._id, workspace_id: workspaceId },
    {
      $set: {
        status: "resolved",
        unread_count: 0,
        last_message_at: new Date(),
      },
    },
    { new: true }
  );

  const sysMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conv._id,
    sender_type: "system",
    sender_id: agentId,
    content: `${agentName} marked this conversation as resolved.`,
  });

  const serializedConv = serializeConversation(updated);
  const serializedMsg = serializeMessage(sysMsg);

  await notifyConversationAndStudent(workspaceId, updated, "conversation_updated", serializedConv);
  await notifyConversationAndStudent(workspaceId, updated, "new_message", serializedMsg);

  return { conversation: serializedConv, system_message: serializedMsg };
}

/**
 * Send a live human agent reply (optionally publishing/replacing a previously generated draft).
 */
export async function sendAgentReply({
  workspaceId,
  agentId,
  conversationId,
  content,
  draftId,
}) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError("Conversation not found.", 404);
  }

  const conv = await Conversation.findOne({ _id: conversationId, workspace_id: workspaceId });
  if (!conv) {
    throw new AppError("Conversation not found.", 404);
  }

  if (draftId && mongoose.Types.ObjectId.isValid(draftId)) {
    await Message.deleteOne({
      _id: draftId,
      workspace_id: workspaceId,
      conversation_id: conv._id,
      is_draft: true,
    });
  }

  const msg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conv._id,
    sender_type: "agent",
    sender_id: agentId,
    content,
    is_draft: false,
  });

  const updatedConv = await Conversation.findOneAndUpdate(
    { _id: conv._id, workspace_id: workspaceId },
    {
      $set: {
        unread_count: 0,
        last_message_at: new Date(),
      },
    },
    { new: true }
  );

  const serializedMsg = serializeMessage(msg);
  await notifyConversationAndStudent(workspaceId, updatedConv, "new_message", serializedMsg);
  await notifyConversationAndStudent(
    workspaceId,
    updatedConv,
    "conversation_updated",
    serializeConversation(updatedConv)
  );

  return serializedMsg;
}

/**
 * Generate an AI-drafted reply for staff (`is_draft: true`), editable before sending.
 */
export async function generateAgentDraft({ workspaceId, agentId, conversationId, deps = {} }) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError("Conversation not found.", 404);
  }

  const conv = await Conversation.findOne({ _id: conversationId, workspace_id: workspaceId });
  if (!conv) {
    throw new AppError("Conversation not found.", 404);
  }

  const workspace = await Workspace.findOne({ _id: workspaceId });
  const messages = await Message.find({
    workspace_id: workspaceId,
    conversation_id: conv._id,
    is_draft: { $ne: true },
  }).sort({ created_at: 1 });

  const recent = messages.slice(-env.MAX_CONVERSATION_HISTORY);
  const lastStudentMsg = [...recent].reverse().find((m) => m.sender_type === "student");
  const query = lastStudentMsg?.content || conv.title || "student inquiry";

  const retrieveFn = deps.retrieveFn || retrieveRelevantChunks;
  let chunks = [];
  try {
    chunks = await retrieveFn({ workspaceId, query });
  } catch {
    chunks = [];
  }

  const contextBlock = formatContextBlock(chunks);
  const systemPrompt = `You are drafting a helpful, polite reply for a human college staff member (${workspace?.name || "College"} Helpdesk).
Use <retrieved_context> if helpful, never invent policies/fees, and write in a clear, ready-to-send staff tone.`;

  const lcMessages = [new SystemMessage(systemPrompt)];
  for (const m of recent) {
    if (m.sender_type === "student") lcMessages.push(new HumanMessage(m.content));
    else if (m.sender_type === "ai" || m.sender_type === "agent") {
      lcMessages.push(new AIMessage(m.content));
    }
  }
  lcMessages.push(
    new HumanMessage(`${contextBlock}\n\nDraft a concise, accurate staff reply to the student.`)
  );

  let draftText =
    "Thank you for reaching out. I am reviewing your request with our office and will update you shortly.";

  try {
    const model = deps.chatModel || createChatModel({ streaming: false });
    const response = await model.invoke(lcMessages, {
      signal: AbortSignal.timeout(15000),
    });
    const text =
      typeof response.content === "string"
        ? response.content.trim()
        : Array.isArray(response.content)
          ? response.content.map((p) => p?.text || "").join("").trim()
          : "";
    if (text) draftText = text;
  } catch (err) {
    logger.warn("AI draft generation fell back to template", { error: err.message });
  }

  const draftMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conv._id,
    sender_type: "agent",
    sender_id: agentId,
    content: draftText,
    is_draft: true,
  });

  return serializeMessage(draftMsg);
}
