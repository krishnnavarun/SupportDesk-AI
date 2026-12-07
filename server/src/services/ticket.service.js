/**
 * Ticket CRUD, filtering, pagination, and full audit history tracking.
 */

import mongoose from "mongoose";
import { AppError } from "../middleware/errorHandler.js";
import { serializeTicket, Ticket } from "../models/Ticket.model.js";
import { User } from "../models/User.model.js";

/**
 * List tickets with filters and pagination (students see ONLY their own tickets).
 */
export async function listTickets({
  workspaceId,
  userId,
  role,
  status,
  priority,
  category,
  assignedTo,
  conversationId,
  page = 1,
  limit = 20,
}) {
  const filter = { workspace_id: workspaceId };

  if (role === "student") {
    filter.created_by = userId;
  }
  if (status && status !== "all") {
    filter.status = status;
  }
  if (priority && priority !== "all") {
    filter.priority = priority;
  }
  if (category && category !== "all") {
    filter.category = category;
  }
  if (assignedTo && mongoose.Types.ObjectId.isValid(assignedTo)) {
    filter.assigned_to = assignedTo;
  }
  if (conversationId && mongoose.Types.ObjectId.isValid(conversationId)) {
    filter.conversation_id = conversationId;
  }

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const skip = (safePage - 1) * safeLimit;

  const allMatching = await Ticket.find(filter).sort({ created_at: -1 });
  const total = allMatching.length;
  const pageDocs = allMatching.slice(skip, skip + safeLimit);

  const users = await User.find({ workspace_id: workspaceId }, { name: 1, email: 1, role: 1 });
  const userMap = new Map(users.map((u) => [String(u._id), u]));

  const items = pageDocs.map((doc) => {
    const serialized = serializeTicket(doc);
    const creator = userMap.get(serialized.created_by);
    const assignee = serialized.assigned_to ? userMap.get(serialized.assigned_to) : null;
    return {
      ...serialized,
      creator: creator ? { id: String(creator._id), name: creator.name, email: creator.email } : null,
      assignee: assignee ? { id: String(assignee._id), name: assignee.name } : null,
    };
  });

  return { items, total, page: safePage, limit: safeLimit };
}

export async function getTicketById({ workspaceId, userId, role, ticketId }) {
  if (!mongoose.Types.ObjectId.isValid(ticketId)) {
    throw new AppError("Ticket not found.", 404);
  }

  const filter =
    role === "student"
      ? { _id: ticketId, workspace_id: workspaceId, created_by: userId }
      : { _id: ticketId, workspace_id: workspaceId };

  const ticket = await Ticket.findOne(filter);
  if (!ticket) {
    throw new AppError("Ticket not found.", 404);
  }
  return serializeTicket(ticket);
}

export async function createManualTicket({ workspaceId, userId, role, payload }) {
  const conversationOid =
    payload.conversation_id && mongoose.Types.ObjectId.isValid(payload.conversation_id)
      ? payload.conversation_id
      : null;

  const ticket = await Ticket.create({
    workspace_id: workspaceId,
    created_by: userId,
    conversation_id: conversationOid,
    type: payload.type || "query",
    title: payload.title,
    description: payload.description,
    category: payload.category || "general",
    priority: payload.priority || "medium",
    sentiment: "neutral",
    status: "open",
    history: [
      {
        status: "open",
        note: "Ticket created manually",
        actor_id: userId,
        actor_role: role,
        changed_at: new Date(),
      },
    ],
  });

  return serializeTicket(ticket);
}

export async function updateTicket({ workspaceId, actorId, actorRole, ticketId, payload }) {
  if (!mongoose.Types.ObjectId.isValid(ticketId)) {
    throw new AppError("Ticket not found.", 404);
  }

  const existing = await Ticket.findOne({ _id: ticketId, workspace_id: workspaceId });
  if (!existing) {
    throw new AppError("Ticket not found.", 404);
  }

  const updates = {};
  if (payload.status !== undefined) updates.status = payload.status;
  if (payload.priority !== undefined) updates.priority = payload.priority;
  if (payload.assigned_to !== undefined) {
    if (payload.assigned_to === null || payload.assigned_to === "") {
      updates.assigned_to = null;
    } else if (!mongoose.Types.ObjectId.isValid(payload.assigned_to)) {
      throw new AppError("Invalid assignee user ID.", 400);
    } else {
      const assignee = await User.findOne({
        _id: payload.assigned_to,
        workspace_id: workspaceId,
      });
      if (!assignee) {
        throw new AppError("Assignee not found in this workspace.", 404);
      }
      updates.assigned_to = assignee._id;
    }
  }

  const nextStatus = payload.status ?? existing.status;
  const shouldAppendHistory =
    payload.status !== undefined ||
    Boolean(payload.note) ||
    payload.priority !== undefined ||
    payload.assigned_to !== undefined;

  const historyList = [...(existing.history || [])];
  if (shouldAppendHistory) {
    const defaultNoteParts = [];
    if (payload.status && payload.status !== existing.status) {
      defaultNoteParts.push(`Status changed from ${existing.status} to ${payload.status}`);
    }
    if (payload.priority && payload.priority !== existing.priority) {
      defaultNoteParts.push(`Priority set to ${payload.priority}`);
    }
    if (payload.assigned_to !== undefined) {
      defaultNoteParts.push(payload.assigned_to ? "Ticket assigned" : "Ticket unassigned");
    }

    historyList.push({
      status: nextStatus,
      note: payload.note || defaultNoteParts.join("; ") || "Ticket updated",
      actor_id: actorId,
      actor_role: actorRole,
      changed_at: new Date(),
    });
    updates.history = historyList;
  }

  const updated = await Ticket.findOneAndUpdate(
    { _id: ticketId, workspace_id: workspaceId },
    { $set: updates },
    { new: true }
  );

  return serializeTicket(updated);
}
