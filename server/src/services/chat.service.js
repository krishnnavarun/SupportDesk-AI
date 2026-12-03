/**
 * Conversation management, SSE chat streaming orchestration, rolling memory, and message rating.
 */

import mongoose from "mongoose";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { AppError } from "../middleware/errorHandler.js";
import { Conversation, serializeConversation } from "../models/Conversation.model.js";
import { Message, serializeMessage } from "../models/Message.model.js";
import { Workspace } from "../models/Workspace.model.js";
import { publishWsEvent } from "../ws/wsServer.js";
import { streamRagAnswer } from "./rag/generator.js";
import { retrieveRelevantChunks } from "./rag/retriever.js";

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
  role,
  conversationId,
  message,
  emit,
  isDisconnected,
  deps = {},
}) {
  const retrieveFn = deps.retrieveFn || retrieveRelevantChunks;
  const streamRagFn = deps.streamRagFn || streamRagAnswer;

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

  await Conversation.updateOne(
    { _id: conversation._id, workspace_id: workspaceId },
    { $set: { last_message_at: new Date() } }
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

  // 4. Retrieve tenant-filtered chunks via Atlas Vector Search.
  let retrievedChunks = [];
  try {
    retrievedChunks = await retrieveFn({
      workspaceId,
      query: message,
    });
  } catch (err) {
    logger.warn("Vector retrieval failed; falling back to empty context", {
      error: err.message,
    });
  }

  // 5. Stream AI answer tokens (keep running even if client disconnects so DB stays consistent).
  const ragResult = await streamRagFn({
    question: message,
    retrievedChunks,
    history: recentHistory,
    summary: conversation.summary || "",
    workspaceSettings: workspace.settings || {},
    onToken: async (token) => {
      if (!isDisconnected()) {
        emit("token", { text: token });
      }
    },
  });

  // 6. Persist the full AI message after stream completion.
  const aiMsg = await Message.create({
    workspace_id: workspaceId,
    conversation_id: conversation._id,
    sender_type: "ai",
    sender_id: null,
    content: ragResult.content,
    citations: ragResult.citations,
    confidence: ragResult.confidence,
  });

  await Conversation.updateOne(
    { _id: conversation._id, workspace_id: workspaceId },
    { $set: { last_message_at: new Date() } }
  );

  await updateRollingSummaryIfNeeded(conversation, [...allMessages, studentMsg, aiMsg]);

  if (!isDisconnected()) {
    if (ragResult.citations.length > 0) {
      emit("citations", { citations: ragResult.citations });
    }
    emit("done", {
      conversation_id: String(conversation._id),
      message_id: String(aiMsg._id),
      confidence: ragResult.confidence,
      low_confidence: ragResult.lowConfidence,
      citations: ragResult.citations,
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
