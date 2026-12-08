/**
 * Conversation management, SSE chat streaming orchestration, rolling memory, and message rating.
 */

import mongoose from "mongoose";
import { env } from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";
import { Conversation, serializeConversation } from "../models/Conversation.model.js";
import { Message, serializeMessage } from "../models/Message.model.js";
import { Workspace } from "../models/Workspace.model.js";
import { publishWsEvent } from "../ws/wsServer.js";
import { runAgentTurn } from "./agent/agentLoop.js";
import { estimateTokens, recordUsage } from "./quota.service.js";

/**
 * Find an existing conversation (enforcing tenant & student ownership) or create a new one.
 */
async function getOrCreateConversation({ workspaceId, userId, role, conversationId, firstMessage }) {
  if (conversationId) {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      throw new AppError("Conversation not found.", 404);
    }
    const filter =
      role === "student"
        ? { _id: conversationId, workspace_id: workspaceId, user_id: userId }
        : { _id: conversationId, workspace_id: workspaceId };

    const existing = await Conversation.findOne(filter);
    if (!existing) {
      throw new AppError("Conversation not found.", 404);
    }
    return existing;
  }

  const title =
    firstMessage.length > 50 ? `${firstMessage.slice(0, 47).trim()}...` : firstMessage;

  return Conversation.create({
    workspace_id: workspaceId,
    user_id: userId,
    channel: "web",
    status: "ai",
    title,
    last_message_at: new Date(),
  });
}

/**
 * Maintain a compact rolling summary when older messages fall outside the recent window.
 */
async function updateRollingSummaryIfNeeded(conversation, allMessages) {
  const limit = env.MAX_CONVERSATION_HISTORY;
  if (allMessages.length <= limit) return;

  const older = allMessages.slice(0, allMessages.length - limit);
  const compact = older
    .slice(-6)
    .map((m) => `${m.sender_type}: ${m.content.slice(0, 120)}`)
    .join(" | ");

  await Conversation.updateOne(
    { _id: conversation._id, workspace_id: conversation.workspace_id },
    { $set: { summary: compact } }
  );
}

/**
 * Handle one chat turn with SSE events (`token`, `citations`, `done`).
 * Always persists the complete AI reply even if the HTTP client disconnects mid-stream.
 */
export async function handleChatTurn({
  workspaceId,
  userId,
  userEmail = "",
  role,
  conversationId,
  message,
  emit,
  isDisconnected,
  deps = {},
}) {
  const runAgentFn = deps.runAgentFn || runAgentTurn;

  const workspace = await Workspace.findOne({ _id: workspaceId });
  if (!workspace) {
    throw new AppError("Workspace not found.", 404);
  }

  const conversation = await getOrCreateConversation({
    workspaceId,
    userId,
    role,
    conversationId,
    firstMessage: message,
  });

  // 1. Save the student's message first.
  const studentMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conversation._id,
    sender_type: "student",
    sender_id: userId,
    content: message,
  });

  const nextUnread =
    conversation.status === "human" || conversation.status === "waiting_human"
      ? (conversation.unread_count || 0) + 1
      : conversation.unread_count || 0;

  await Conversation.updateOne(
    { _id: conversation._id, workspace_id: workspaceId },
    { $set: { last_message_at: new Date(), unread_count: nextUnread } }
  );

  // 2. If a human staff member has claimed this conversation, AI stays silent.
  if (conversation.status === "human") {
    const serialized = serializeMessage(studentMsg);
    await publishWsEvent({
      room: `staff:${workspaceId}`,
      event: "new_message",
      data: serialized,
    });
    await publishWsEvent({
      room: `conv:${workspaceId}:${conversation._id}`,
      event: "new_message",
      data: serialized,
    });
    if (!isDisconnected()) {
      emit("done", {
        conversation_id: String(conversation._id),
        message_id: String(studentMsg._id),
        human_active: true,
      });
    }
    return;
  }

  // 3. Load recent conversation history + summary.
  const allMessages = await Message.find({
    workspace_id: workspaceId,
    conversation_id: conversation._id,
    _id: { $ne: studentMsg._id },
    is_draft: { $ne: true },
  }).sort({ created_at: 1 });

  const recentHistory = allMessages.slice(-env.MAX_CONVERSATION_HISTORY);

  // 4. Run the AI agent loop (guardrails -> escalation -> tools/RAG -> output check).
  const safeEmit = async (event, data) => {
    if (!isDisconnected()) {
      emit(event, data);
    }
  };

  const agentResult = await runAgentFn({
    workspaceId,
    userId,
    userEmail,
    role,
    conversationId: conversation._id,
    message,
    history: recentHistory,
    summary: conversation.summary || "",
    workspaceSettings: workspace.settings || {},
    emit: safeEmit,
    deps,
  });

  // 5. Persist the full AI message after stream completion (even if client disconnected).
  const aiMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conversation._id,
    sender_type: "ai",
    sender_id: null,
    content: agentResult.content,
    citations: agentResult.citations,
    tool_calls: agentResult.toolCalls,
    confidence: agentResult.confidence,
  });

  await Conversation.updateOne(
    { _id: conversation._id, workspace_id: workspaceId },
    { $set: { last_message_at: new Date() } }
  );

  await recordUsage({
    workspaceId,
    userId,
    tokens: estimateTokens(message, agentResult.content),
  }).catch(() => {});

  await updateRollingSummaryIfNeeded(conversation, [...allMessages, studentMsg, aiMsg]);

  if (!isDisconnected()) {
    if (agentResult.citations.length > 0) {
      emit("citations", { citations: agentResult.citations });
    }
    emit("done", {
      conversation_id: String(conversation._id),
      message_id: String(aiMsg._id),
      confidence: agentResult.confidence,
      low_confidence: agentResult.lowConfidence,
      citations: agentResult.citations,
      tool_calls: agentResult.toolCalls,
      escalated: agentResult.escalated,
      approval_required: agentResult.approvalRequired,
    });
  }
}

export async function listConversations({ workspaceId, userId, role }) {
  const filter =
    role === "student"
      ? { workspace_id: workspaceId, user_id: userId }
      : { workspace_id: workspaceId };

  const docs = await Conversation.find(filter).sort({ last_message_at: -1 });
  return docs.map(serializeConversation);
}

export async function getConversationWithMessages({ workspaceId, userId, role, conversationId }) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError("Conversation not found.", 404);
  }

  const filter =
    role === "student"
      ? { _id: conversationId, workspace_id: workspaceId, user_id: userId }
      : { _id: conversationId, workspace_id: workspaceId };

  const conversation = await Conversation.findOne(filter);
  if (!conversation) {
    throw new AppError("Conversation not found.", 404);
  }

  const msgFilter = {
    workspace_id: workspaceId,
    conversation_id: conversation._id,
    ...(role === "student" ? { is_draft: { $ne: true } } : {}),
  };

  const messages = await Message.find(msgFilter).sort({ created_at: 1 });

  return {
    conversation: serializeConversation(conversation),
    messages: messages.map(serializeMessage),
  };
}

export async function rateMessage({ workspaceId, userId, role, messageId, score, comment }) {
  if (!mongoose.Types.ObjectId.isValid(messageId)) {
    throw new AppError("Message not found.", 404);
  }

  const message = await Message.findOne({ _id: messageId, workspace_id: workspaceId });
  if (!message) {
    throw new AppError("Message not found.", 404);
  }

  if (role === "student") {
    const conv = await Conversation.findOne({
      _id: message.conversation_id,
      workspace_id: workspaceId,
      user_id: userId,
    });
    if (!conv) {
      throw new AppError("Message not found.", 404);
    }
  }

  const updated = await Message.findOneAndUpdate(
    { _id: messageId, workspace_id: workspaceId },
    {
      $set: {
        rating: {
          score,
          comment: comment || undefined,
          rated_at: new Date(),
        },
      },
    },
    { new: true }
  );

  return serializeMessage(updated);
}

/**
 * Student manually clicks "Talk to a human" to move conversation to `waiting_human`.
 */
export async function escalateConversation({ workspaceId, userId, role, conversationId }) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError("Conversation not found.", 404);
  }

  const filter =
    role === "student"
      ? { _id: conversationId, workspace_id: workspaceId, user_id: userId }
      : { _id: conversationId, workspace_id: workspaceId };

  const updated = await Conversation.findOneAndUpdate(
    filter,
    { $set: { status: "waiting_human", last_message_at: new Date() } },
    { new: true }
  );
  if (!updated) {
    throw new AppError("Conversation not found.", 404);
  }

  const sysMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: updated._id,
    sender_type: "system",
    sender_id: null,
    content: "Conversation escalated to human staff. Please wait for an agent to join.",
  });

  await publishWsEvent({
    room: `staff:${workspaceId}`,
    event: "conversation_updated",
    data: serializeConversation(updated),
  });

  return {
    conversation: serializeConversation(updated),
    system_message: serializeMessage(sysMsg),
  };
}
