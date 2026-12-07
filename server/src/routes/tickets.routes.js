/**
 * Tickets routes (`/tickets/*`).
 */

import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validate } from "../middleware/validate.js";
import { User } from "../models/User.model.js";
import { createTicketSchema, updateTicketSchema } from "../schemas/ticket.schema.js";
import * as ticketService from "../services/ticket.service.js";

const router = Router();

router.use(authenticate);

router.get(
  "/assignees",
  requireRole("agent", "admin"),
  asyncHandler(async (req, res) => {
    const staff = await User.find(
      { workspace_id: req.user.workspaceId },
      { name: 1, email: 1, role: 1 }
    ).sort({ name: 1 });
    res.status(200).json(
      staff
        .filter((u) => u.role === "admin" || u.role === "agent")
        .map((u) => ({ id: String(u._id), name: u.name, role: u.role }))
    );
  })
);

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const data = await ticketService.listTickets({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      role: req.user.role,
      status: req.query.status,
      priority: req.query.priority,
      category: req.query.category,
      assignedTo: req.query.assigned_to,
      conversationId: req.query.conversation_id,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.status(200).json(data);
  })
);

router.post(
  "/",
  validate(createTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await ticketService.createManualTicket({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      role: req.user.role,
      payload: req.body,
    });
    res.status(201).json(ticket);
  })
);

router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const ticket = await ticketService.getTicketById({
      workspaceId: req.user.workspaceId,
      userId: req.user.id,
      role: req.user.role,
      ticketId: req.params.id,
    });
    res.status(200).json(ticket);
  })
);

router.patch(
  "/:id",
  requireRole("agent", "admin"),
  validate(updateTicketSchema),
  asyncHandler(async (req, res) => {
    const ticket = await ticketService.updateTicket({
      workspaceId: req.user.workspaceId,
      actorId: req.user.id,
      actorRole: req.user.role,
      ticketId: req.params.id,
      payload: req.body,
    });
    res.status(200).json(ticket);
  })
);

export default router;
