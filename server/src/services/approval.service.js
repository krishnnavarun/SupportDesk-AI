/**
 * Human-in-the-loop (HITL) sensitive action approval and rejection service.
 */

import mongoose from "mongoose";
import { AppError } from "../middleware/errorHandler.js";
import { Approval, serializeApproval } from "../models/Approval.model.js";
import { Conversation } from "../models/Conversation.model.js";
import { Message, serializeMessage } from "../models/Message.model.js";
import { Ticket } from "../models/Ticket.model.js";
import { publishWsEvent } from "../ws/wsServer.js";

/**
 * List approvals in the current workspace, optionally filtered by status (`pending`, `approved`, `rejected`).
 */
export async function listApprovals({ workspaceId, status }) {
  const filter = { workspace_id: workspaceId };
  if (status && status !== "all") {
    filter.status = status;
  }

  const approvals = await Approval.find(filter).sort({ created_at: -1 });
  if (approvals.length === 0) return [];

  const tickets = await Ticket.find({ workspace_id: workspaceId });
  const ticketMap = new Map(tickets.map((t) => [String(t._id), t]));

  return approvals.map((doc) => {
    const serialized = serializeApproval(doc);
    const ticket = ticketMap.get(serialized.ticket_id);
    return {
      ...serialized,
      ticket: ticket
        ? {
            id: String(ticket._id),
            title: ticket.title,
            status: ticket.status,
            priority: ticket.priority,
            category: ticket.category,
          }
        : null,
    };
  });
}

async function notifyApprovalOutcome({
  workspaceId,
  approval,
  ticket,
  systemMsg,
}) {
  const serializedApproval = serializeApproval(approval);

  await publishWsEvent({
    room: `staff:${workspaceId}`,
    event: "approval_decided",
    data: serializedApproval,
  });

  if (ticket?.created_by) {
    await publishWsEvent({
      room: `user:${workspaceId}:${ticket.created_by}`,
      event: "approval_decided",
      data: serializedApproval,
    });
  }

  if (approval.conversation_id && systemMsg) {
    const serializedMsg = serializeMessage(systemMsg);
    await publishWsEvent({
      room: `conv:${workspaceId}:${approval.conversation_id}`,
      event: "new_message",
      data: serializedMsg,
    });
    if (ticket?.created_by) {
      await publishWsEvent({
        room: `user:${workspaceId}:${ticket.created_by}`,
        event: "new_message",
        data: serializedMsg,
      });
    }
  }
}

/**
 * Approve a pending sensitive action: execute server-side recording, resolve ticket,
 * append system message to conversation, and notify student & staff via WebSocket.
 */
export async function approveAction({ workspaceId, staffId, staffName, approvalId, note }) {
  if (!mongoose.Types.ObjectId.isValid(approvalId)) {
    throw new AppError("Approval request not found.", 404);
  }

  const approval = await Approval.findOne({ _id: approvalId, workspace_id: workspaceId });
  if (!approval) {
    throw new AppError("Approval request not found.", 404);
  }
  if (approval.status !== "pending") {
    throw new AppError(`Approval has already been ${approval.status}.`, 400);
  }

  const now = new Date();
  const updatedApproval = await Approval.findOneAndUpdate(
    { _id: approval._id, workspace_id: workspaceId, status: "pending" },
    {
      $set: {
        status: "approved",
        decided_by: staffId,
        decision_note: note || "Approved by staff",
        decided_at: now,
      },
    },
    { new: true }
  );

  if (!updatedApproval) {
    throw new AppError("Approval has already been decided.", 400);
  }

  // Server-side execution: finalize the linked service-request ticket & log audit history.
  const ticket = await Ticket.findOne({ _id: approval.ticket_id, workspace_id: workspaceId });
  let updatedTicket = ticket;
  if (ticket) {
    const history = [
      ...(ticket.history || []),
      {
        status: "resolved",
        note: `Approved and executed "${approval.action?.name}" by ${staffName}${note ? `: ${note}` : ""}`,
        actor_id: staffId,
        actor_role: "staff",
        changed_at: now,
      },
    ];
    updatedTicket = await Ticket.findOneAndUpdate(
      { _id: ticket._id, workspace_id: workspaceId },
      { $set: { status: "resolved", history } },
      { new: true }
    );
  }

  let systemMsg = null;
  if (approval.conversation_id) {
    systemMsg = await Message.create({
      workspace_id: workspaceId,
      conversation_id: approval.conversation_id,
      sender_type: "system",
      sender_id: staffId,
      content: `Staff (${staffName}) approved your request for "${approval.action?.name}".${note ? ` Note: ${note}` : ""}`,
    });
    await Conversation.updateOne(
      { _id: approval.conversation_id, workspace_id: workspaceId },
      { $set: { last_message_at: now } }
    );
  }

  await notifyApprovalOutcome({
    workspaceId,
    approval: updatedApproval,
    ticket: updatedTicket,
    systemMsg,
  });

  return serializeApproval(updatedApproval);
}

/**
 * Reject a pending sensitive action: close linked ticket, add system message, notify student.
 */
export async function rejectAction({ workspaceId, staffId, staffName, approvalId, note }) {
  if (!mongoose.Types.ObjectId.isValid(approvalId)) {
    throw new AppError("Approval request not found.", 404);
  }

  const approval = await Approval.findOne({ _id: approvalId, workspace_id: workspaceId });
  if (!approval) {
    throw new AppError("Approval request not found.", 404);
  }
  if (approval.status !== "pending") {
    throw new AppError(`Approval has already been ${approval.status}.`, 400);
  }

  const now = new Date();
  const updatedApproval = await Approval.findOneAndUpdate(
    { _id: approval._id, workspace_id: workspaceId, status: "pending" },
    {
      $set: {
        status: "rejected",
        decided_by: staffId,
        decision_note: note || "Rejected by staff",
        decided_at: now,
      },
    },
    { new: true }
  );

  if (!updatedApproval) {
    throw new AppError("Approval has already been decided.", 400);
  }

  const ticket = await Ticket.findOne({ _id: approval.ticket_id, workspace_id: workspaceId });
  let updatedTicket = ticket;
  if (ticket) {
    const history = [
      ...(ticket.history || []),
      {
        status: "closed",
        note: `Rejected "${approval.action?.name}" by ${staffName}${note ? `: ${note}` : ""}`,
        actor_id: staffId,
        actor_role: "staff",
        changed_at: now,
      },
    ];
    updatedTicket = await Ticket.findOneAndUpdate(
      { _id: ticket._id, workspace_id: workspaceId },
      { $set: { status: "closed", history } },
      { new: true }
    );
  }

  let systemMsg = null;
  if (approval.conversation_id) {
    systemMsg = await Message.create({
      workspace_id: workspaceId,
      conversation_id: approval.conversation_id,
      sender_type: "system",
      sender_id: staffId,
      content: `Staff (${staffName}) rejected the request for "${approval.action?.name}".${note ? ` Reason: ${note}` : ""}`,
    });
    await Conversation.updateOne(
      { _id: approval.conversation_id, workspace_id: workspaceId },
      { $set: { last_message_at: now } }
    );
  }

  await notifyApprovalOutcome({
    workspaceId,
    approval: updatedApproval,
    ticket: updatedTicket,
    systemMsg,
  });

  return serializeApproval(updatedApproval);
}
