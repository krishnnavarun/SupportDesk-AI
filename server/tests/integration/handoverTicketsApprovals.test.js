import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/models/User.model.js", async () => {
  const actual = await vi.importActual("../../src/models/User.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, User: createFakeCollectionModel(["email"]) };
});

vi.mock("../../src/models/Workspace.model.js", async () => {
  const actual = await vi.importActual("../../src/models/Workspace.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, Workspace: createFakeCollectionModel(["slug", "public_key"]) };
});

vi.mock("../../src/models/Conversation.model.js", async () => {
  const actual = await vi.importActual("../../src/models/Conversation.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, Conversation: createFakeCollectionModel() };
});

vi.mock("../../src/models/Message.model.js", async () => {
  const actual = await vi.importActual("../../src/models/Message.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, Message: createFakeCollectionModel() };
});

vi.mock("../../src/models/Ticket.model.js", async () => {
  const actual = await vi.importActual("../../src/models/Ticket.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, Ticket: createFakeCollectionModel() };
});

vi.mock("../../src/models/Approval.model.js", async () => {
  const actual = await vi.importActual("../../src/models/Approval.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, Approval: createFakeCollectionModel() };
});

vi.mock("../../src/ws/wsServer.js", () => ({
  publishWsEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/services/rag/retriever.js", () => ({
  retrieveRelevantChunks: vi.fn(async () => []),
}));

vi.mock("../../src/config/env.js", async () => {
  const actual = await vi.importActual("../../src/config/env.js");
  return {
    ...actual,
    env: { ...actual.env, LLM_PROVIDER: "groq", GROQ_API_KEY: "test-key" },
  };
});

vi.mock("@langchain/groq", () => ({
  ChatGroq: vi.fn().mockImplementation(() => ({
    invoke: async () => ({ content: "Draft staff reply: we are reviewing your request." }),
  })),
}));

import { createApp } from "../../src/app.js";
import { Approval } from "../../src/models/Approval.model.js";
import { Conversation } from "../../src/models/Conversation.model.js";
import { Message } from "../../src/models/Message.model.js";
import { Ticket } from "../../src/models/Ticket.model.js";
import { User } from "../../src/models/User.model.js";
import { Workspace } from "../../src/models/Workspace.model.js";
import { publishWsEvent } from "../../src/ws/wsServer.js";

describe("Phase 7 Integration & Security: Handover Inbox, Tickets & Approvals", () => {
  let app;

  beforeEach(() => {
    User.clear();
    Workspace.clear();
    Conversation.clear();
    Message.clear();
    Ticket.clear();
    Approval.clear();
    vi.clearAllMocks();
    app = createApp();
  });

  it("supports handover claim/draft/reply/release/resolve, ticket lifecycle, approvals, and tenant isolation", async () => {
    // 1. Setup College A (admin + student) and College B (admin).
    const adminA = await request(app).post("/auth/register").send({
      name: "Admin A",
      email: "admin@a.edu",
      password: "Password123!",
      workspace_name: "College A",
    });
    const studentA = await request(app).post("/auth/register").send({
      name: "Student A",
      email: "student@a.edu",
      password: "Password123!",
      workspace_slug: adminA.body.workspace.slug,
    });
    const adminB = await request(app).post("/auth/register").send({
      name: "Admin B",
      email: "admin@b.edu",
      password: "Password123!",
      workspace_name: "College B",
    });

    const staffToken = adminA.body.access_token;
    const studentToken = studentA.body.access_token;
    const otherToken = adminB.body.access_token;

    // 2. Create conversation + student message and escalate.
    const conv = await Conversation.create({
      workspace_id: adminA.body.workspace.id,
      user_id: studentA.body.user.id,
      title: "Need hostel room change",
      status: "ai",
    });
    await Message.create({
      workspace_id: adminA.body.workspace.id,
      conversation_id: conv._id,
      sender_type: "student",
      sender_id: studentA.body.user.id,
      content: "Can I talk to staff about changing hostel rooms?",
    });

    const escRes = await request(app)
      .post(`/conversations/${conv._id}/escalate`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(escRes.status).toBe(200);
    expect(escRes.body.conversation.status).toBe("waiting_human");

    // Student cannot access /inbox (403).
    expect(
      (await request(app).get("/inbox").set("Authorization", `Bearer ${studentToken}`)).status
    ).toBe(403);

    // Staff lists waiting_human inbox and claims conversation.
    const inboxWaiting = await request(app)
      .get("/inbox?status=waiting_human")
      .set("Authorization", `Bearer ${staffToken}`);
    expect(inboxWaiting.status).toBe(200);
    expect(inboxWaiting.body).toHaveLength(1);

    const claimRes = await request(app)
      .post(`/conversations/${conv._id}/claim`)
      .set("Authorization", `Bearer ${staffToken}`);
    expect(claimRes.status).toBe(200);
    expect(claimRes.body.conversation.status).toBe("human");

    // Generate AI draft reply (hidden from student until sent).
    const draftRes = await request(app)
      .post(`/conversations/${conv._id}/draft`)
      .set("Authorization", `Bearer ${staffToken}`);
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.is_draft).toBe(true);

    const studentViewBeforeSend = await request(app)
      .get(`/conversations/${conv._id}`)
      .set("Authorization", `Bearer ${studentToken}`);
    expect(studentViewBeforeSend.body.messages.some((m) => m.is_draft)).toBe(false);

    // Staff edits & sends reply using draft_id.
    const replyRes = await request(app)
      .post(`/conversations/${conv._id}/messages`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ content: "Approved! Please visit the warden desk.", draft_id: draftRes.body.id });
    expect(replyRes.status).toBe(201);
    expect(replyRes.body.is_draft).toBe(false);

    // Resolve conversation -> then attempting to claim a resolved conversation fails (400).
    const resolveRes = await request(app)
      .post(`/conversations/${conv._id}/resolve`)
      .set("Authorization", `Bearer ${staffToken}`);
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.conversation.status).toBe("resolved");

    const invalidClaim = await request(app)
      .post(`/conversations/${conv._id}/claim`)
      .set("Authorization", `Bearer ${staffToken}`);
    expect(invalidClaim.status).toBe(400);

    // 3. Tickets: student creates ticket, staff updates status & history.
    const ticketRes = await request(app)
      .post("/tickets")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({
        title: "Wi-Fi not working in Block B",
        description: "Room 302 has no Wi-Fi signal since morning.",
        category: "hostel",
        priority: "high",
      });
    expect(ticketRes.status).toBe(201);
    const ticketId = ticketRes.body.id;

    const patchTicket = await request(app)
      .patch(`/tickets/${ticketId}`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ status: "in_progress", note: "IT team dispatched" });
    expect(patchTicket.status).toBe(200);
    expect(patchTicket.body.history).toHaveLength(2);

    // 4. Approvals: create pending approval, staff approves -> ticket resolved + WS notified.
    const approvalTicket = await Ticket.create({
      workspace_id: adminA.body.workspace.id,
      created_by: studentA.body.user.id,
      conversation_id: conv._id,
      type: "service_request",
      title: "Approval requested: fee_refund",
      description: "Duplicate payment",
      status: "waiting_approval",
    });
    const approval = await Approval.create({
      workspace_id: adminA.body.workspace.id,
      ticket_id: approvalTicket._id,
      conversation_id: conv._id,
      action: { name: "fee_refund", arguments: { amount: 2500 } },
      reason: "Duplicate fee payment",
      status: "pending",
    });

    const approveRes = await request(app)
      .post(`/approvals/${approval._id}/approve`)
      .set("Authorization", `Bearer ${staffToken}`)
      .send({ note: "Verified receipt" });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.status).toBe("approved");
    expect(publishWsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ event: "approval_decided" })
    );

    const updatedTicket = await Ticket.findOne({ _id: approvalTicket._id });
    expect(updatedTicket.status).toBe("resolved");

    // Cannot approve twice.
    expect(
      (
        await request(app)
          .post(`/approvals/${approval._id}/approve`)
          .set("Authorization", `Bearer ${staffToken}`)
          .send({})
      ).status
    ).toBe(400);

    // 5. Cross-tenant isolation: Admin B cannot access College A's ticket, inbox claim, or approval.
    expect(
      (await request(app).get(`/tickets/${ticketId}`).set("Authorization", `Bearer ${otherToken}`)).status
    ).toBe(404);
    expect(
      (await request(app).post(`/conversations/${conv._id}/claim`).set("Authorization", `Bearer ${otherToken}`)).status
    ).toBe(404);
    expect(
      (await request(app).post(`/approvals/${approval._id}/reject`).set("Authorization", `Bearer ${otherToken}`)).status
    ).toBe(404);
  });
});
