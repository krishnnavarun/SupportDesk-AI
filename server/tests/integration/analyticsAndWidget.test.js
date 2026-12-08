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

vi.mock("../../src/models/Usage.model.js", async () => {
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { Usage: createFakeCollectionModel() };
});

vi.mock("../../src/models/GuardrailLog.model.js", async () => {
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { GuardrailLog: createFakeCollectionModel() };
});

vi.mock("../../src/services/rag/retriever.js", () => ({
  retrieveRelevantChunks: vi.fn(async () => [
    {
      document_id: "65f111111111111111111111",
      source_title: "Hostel Handbook",
      page: 1,
      chunk_index: 0,
      text: "Hostel curfew is 9 PM.",
      score: 0.88,
    },
  ]),
}));

vi.mock("../../src/services/rag/generator.js", async () => {
  const actual = await vi.importActual("../../src/services/rag/generator.js");
  return {
    ...actual,
    streamRagAnswer: vi.fn(async ({ onToken }) => {
      await onToken("Hostel curfew is 9 PM [1].");
      return {
        content: "Hostel curfew is 9 PM [1].",
        citations: [
          {
            document_id: "65f111111111111111111111",
            title: "Hostel Handbook",
            page: 1,
            snippet: "Hostel curfew is 9 PM.",
          },
        ],
        confidence: 0.9,
        lowConfidence: false,
      };
    }),
  };
});

import { createApp } from "../../src/app.js";
import { Conversation } from "../../src/models/Conversation.model.js";
import { GuardrailLog } from "../../src/models/GuardrailLog.model.js";
import { Message } from "../../src/models/Message.model.js";
import { Ticket } from "../../src/models/Ticket.model.js";
import { Usage } from "../../src/models/Usage.model.js";
import { User } from "../../src/models/User.model.js";
import { Workspace } from "../../src/models/Workspace.model.js";

describe("Phase 8 Integration & Security: Analytics, Quotas & Widget", () => {
  let app;

  beforeEach(() => {
    User.clear();
    Workspace.clear();
    Conversation.clear();
    Message.clear();
    Ticket.clear();
    Usage.clear();
    GuardrailLog.clear();
    app = createApp();
  });

  it("computes workspace-isolated analytics summary for admins only", async () => {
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

    // Seed conversations, messages (1 answered, 1 unanswered low-confidence), ticket, usage.
    const conv1 = await Conversation.create({
      workspace_id: adminA.body.workspace.id,
      user_id: studentA.body.user.id,
      status: "ai",
    });
    await Message.create({
      workspace_id: adminA.body.workspace.id,
      conversation_id: conv1._id,
      sender_type: "student",
      content: "What is the hostel curfew?",
    });
    await Message.create({
      workspace_id: adminA.body.workspace.id,
      conversation_id: conv1._id,
      sender_type: "ai",
      content: "Hostel curfew is 9 PM [1].",
      confidence: 0.9,
      rating: { score: "up" },
    });

    const conv2 = await Conversation.create({
      workspace_id: adminA.body.workspace.id,
      user_id: studentA.body.user.id,
      status: "waiting_human",
    });
    await Message.create({
      workspace_id: adminA.body.workspace.id,
      conversation_id: conv2._id,
      sender_type: "student",
      content: "Where is the swimming pool schedule?",
    });
    await Message.create({
      workspace_id: adminA.body.workspace.id,
      conversation_id: conv2._id,
      sender_type: "ai",
      content: "I don't know from the uploaded documents.",
      confidence: 0,
    });

    await Ticket.create({
      workspace_id: adminA.body.workspace.id,
      created_by: studentA.body.user.id,
      title: "Need pool schedule",
      description: "Missing circular",
      category: "general",
      status: "open",
    });
    await Usage.create({
      workspace_id: adminA.body.workspace.id,
      user_id: studentA.body.user.id,
      date: new Date().toISOString().slice(0, 10),
      message_count: 2,
      token_estimate: 140,
    });

    // Student blocked (403).
    expect(
      (
        await request(app)
          .get("/analytics/summary?range=7d")
          .set("Authorization", `Bearer ${studentA.body.access_token}`)
      ).status
    ).toBe(403);

    const summaryRes = await request(app)
      .get("/analytics/summary?range=7d")
      .set("Authorization", `Bearer ${adminA.body.access_token}`);

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.total_conversations).toBe(2);
    expect(summaryRes.body.ai_resolution_rate).toBe(50);
    expect(summaryRes.body.handover_rate).toBe(50);
    expect(summaryRes.body.thumbs_up_ratio).toBe(100);
    expect(summaryRes.body.estimated_token_usage).toBe(140);
    expect(summaryRes.body.unanswered_topics[0].question).toContain("swimming pool");
  });

  it("enforces widget allowed_origins, streams guest RAG chat, and requires name+email for guest tickets", async () => {
    const adminA = await request(app).post("/auth/register").send({
      name: "Admin A",
      email: "admin@a.edu",
      password: "Password123!",
      workspace_name: "College A",
    });
    const publicKey = adminA.body.workspace.public_key;

    await request(app)
      .patch("/workspaces/me")
      .set("Authorization", `Bearer ${adminA.body.access_token}`)
      .send({ settings: { allowed_origins: ["https://portal.college.edu"] } });

    // Disallowed origin gets 403.
    const blockedOrigin = await request(app)
      .get(`/widget/config?public_key=${publicKey}`)
      .set("Origin", "https://evil-site.com");
    expect(blockedOrigin.status).toBe(403);

    // Allowed origin gets workspace theme config.
    const okConfig = await request(app)
      .get(`/widget/config?public_key=${publicKey}`)
      .set("Origin", "https://portal.college.edu");
    expect(okConfig.status).toBe(200);
    expect(okConfig.body.workspace_name).toBe("College A");

    // Guest RAG chat streams cleanly.
    const chatRes = await request(app)
      .post("/widget/chat")
      .set("Origin", "https://portal.college.edu")
      .send({ public_key: publicKey, message: "What is hostel curfew?" });
    expect(chatRes.status).toBe(200);
    expect(chatRes.text).toContain("Hostel curfew is 9 PM [1].");

    // Guest ticket without name/email is rejected (422).
    const badTicket = await request(app)
      .post("/widget/ticket")
      .set("Origin", "https://portal.college.edu")
      .send({ public_key: publicKey, title: "Help", description: "Need help" });
    expect(badTicket.status).toBe(422);

    // Guest ticket with name + email succeeds.
    const okTicket = await request(app)
      .post("/widget/ticket")
      .set("Origin", "https://portal.college.edu")
      .send({
        public_key: publicKey,
        guest_name: "Riya Guest",
        guest_email: "riya@example.com",
        title: "Admission query",
        description: "When do admissions open?",
      });
    expect(okTicket.status).toBe(201);
    expect(okTicket.body.description).toContain("riya@example.com");
  });
});
