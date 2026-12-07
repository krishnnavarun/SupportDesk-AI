/**
 * Zod validation schemas for tickets, inbox replies, and approvals.
 */

import { z } from "zod";
import { TICKET_PRIORITIES, TICKET_STATUSES, TICKET_TYPES } from "../models/Ticket.model.js";

export const createTicketSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(150),
  description: z.string().trim().min(5, "Description must be at least 5 characters").max(2000),
  category: z.enum(["fees", "exams", "hostel", "bus", "certificates", "general"]).default("general"),
  priority: z.enum(TICKET_PRIORITIES).default("medium"),
  type: z.enum(TICKET_TYPES).default("query"),
  conversation_id: z.string().trim().optional(),
});

export const updateTicketSchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  assigned_to: z.string().trim().nullable().optional(),
  note: z.string().trim().max(1000).optional(),
});

export const agentReplySchema = z.object({
  content: z.string().trim().min(1, "Reply cannot be empty").max(4000),
  draft_id: z.string().trim().optional(),
});

export const approvalDecisionSchema = z.object({
  note: z.string().trim().max(1000).optional(),
});
