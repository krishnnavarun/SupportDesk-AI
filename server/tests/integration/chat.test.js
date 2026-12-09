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

vi.mock("../../src/models/Usage.model.js", async () => {
  const actual = await vi.importActual("../../src/models/Usage.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, Usage: createFakeCollectionModel() };
});

vi.mock("../../src/ws/wsServer.js", () => ({
  publishWsEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/services/rag/retriever.js", () => ({
  retrieveRelevantChunks: vi.fn(async () => [
    {
      document_id: "65f111111111111111111111",
      source_title: "Fee Circular",
      page: 2,
      chunk_index: 0,
      text: "Tuition fees must be paid before August 15.",
      score: 0.89,
    },
  ]),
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
    bindTools: () => ({
      invoke: async (messages) => {
        const last = messages[messages.length - 1];
        if (last?._getType?.() === "tool") {
          return {
            content: "Tuition fees are due before August 15 [1].",
            tool_calls: [],
          };
        }
        return {
          content: "",
          tool_calls: [
            {
              id: "call_1",
              name: "kb_search",
              args: { query: "tuition fee deadline" },
            },
          ],
        };
      },
    }),
  })),
}));

import { createApp } from "../../src/app.js";
import { Conversation } from "../../src/models/Conversation.model.js";
import { Message } from "../../src/models/Message.model.js";
import { Usage } from "../../src/models/Usage.model.js";
import { User } from "../../src/models/User.model.js";
import { Workspace } from "../../src/models/Workspace.model.js";
import { publishWsEvent } from "../../src/ws/wsServer.js";

function parseSseEvents(rawText) {
  return rawText
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const eventMatch = block.match(/^event:\s*(.+)$/m);
      const dataMatch = block.match(/^data:\s*(.+)$/m);
      return {
        event: eventMatch?.[1]?.trim(),
        data: dataMatch ? JSON.parse(dataMatch[1]) : null,
      };
    });
}

describe("Phase 5 Integration & Security: SSE Chat, Citations, Rating & Isolation", () => {
  let app;

  beforeEach(() => {
    User.clear();
    Workspace.clear();
    Conversation.clear();
    Message.clear();
    Usage.clear();
    vi.clearAllMocks();
    app = createApp();
  });

  it("streams SSE tokens + citations, saves messages, rates answer, and isolates conversations", async () => {
    // 1. Setup College A (admin + 2 students) and College B (student).
    const adminA = await request(app).post("/auth/register").send({
      name: "Admin A",
      email: "admin@a.edu",
      password: "Password123!",
      workspace_name: "College A",
    });

    const studentA1 = await request(app).post("/auth/register").send({
      name: "Student A1",
      email: "s1@a.edu",
      password: "Password123!",
      workspace_slug: adminA.body.workspace.slug,
    });
    const studentA2 = await request(app).post("/auth/register").send({
      name: "Student A2",
      email: "s2@a.edu",
      password: "Password123!",
      workspace_slug: adminA.body.workspace.slug,
    });

    const adminB = await request(app).post("/auth/register").send({
      name: "Admin B",
      email: "admin@b.edu",
      password: "Password123!",
      workspace_name: "College B",
    });

    // 2. Student A1 streams a chat question.
    const chatRes = await request(app)
      .post("/chat")
      .set("Authorization", `Bearer ${studentA1.body.access_token}`)
      .send({ message: "When is the tuition fee deadline?" });

    expect(chatRes.status).toBe(200);
    expect(chatRes.headers["content-type"]).toContain("text/event-stream");

    const events = parseSseEvents(chatRes.text);
    const tokenEvents = events.filter((e) => e.event === "token").map((e) => e.data.text);
    const doneEvent = events.find((e) => e.event === "done");

    expect(tokenEvents.join("")).toBe("Tuition fees are due before August 15 [1].");
    expect(doneEvent.data.citations).toHaveLength(1);
    expect(doneEvent.data.citations[0].title).toBe("Fee Circular");

    const convId = doneEvent.data.conversation_id;
    const aiMsgId = doneEvent.data.message_id;

    // 3. Student A1 can read & rate own message; Student A2 and Admin B cannot.
    const detailA1 = await request(app)
      .get(`/conversations/${convId}`)
      .set("Authorization", `Bearer ${studentA1.body.access_token}`);
    expect(detailA1.status).toBe(200);
    expect(detailA1.body.messages).toHaveLength(2);

    const rateRes = await request(app)
      .post(`/messages/${aiMsgId}/rating`)
      .set("Authorization", `Bearer ${studentA1.body.access_token}`)
      .send({ score: "up", comment: "Clear answer!" });
    expect(rateRes.status).toBe(200);
    expect(rateRes.body.rating.score).toBe("up");

    // Student A2 (same workspace) cannot view Student A1's conversation.
    expect(
      (
        await request(app)
          .get(`/conversations/${convId}`)
          .set("Authorization", `Bearer ${studentA2.body.access_token}`)
      ).status
    ).toBe(404);

    // Admin B (other workspace) cannot view College A's conversation.
    expect(
      (
        await request(app)
          .get(`/conversations/${convId}`)
          .set("Authorization", `Bearer ${adminB.body.access_token}`)
      ).status
    ).toBe(404);

    // 4. When conversation status is `human`, AI stays silent and forwards to WebSocket.
    await Conversation.updateOne({ _id: convId }, { $set: { status: "human" } });
    const humanTurn = await request(app)
      .post("/chat")
      .set("Authorization", `Bearer ${studentA1.body.access_token}`)
      .send({ conversation_id: convId, message: "Hello staff member!" });

    const humanEvents = parseSseEvents(humanTurn.text);
    expect(humanEvents.filter((e) => e.event === "token")).toHaveLength(0);
    expect(humanEvents.find((e) => e.event === "done").data.human_active).toBe(true);
    expect(publishWsEvent).toHaveBeenCalled();
  });

  it("streams SSE tokens over a real Node HTTP socket without premature close", async () => {
    const http = await import("node:http");
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();

    try {
      const regRes = await fetch(`http://127.0.0.1:${port}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Live User",
          email: "live@a.edu",
          password: "Password123!",
          workspace_name: "Live College",
        }),
      });
      const regData = await regRes.json();

      const chatRes = await fetch(`http://127.0.0.1:${port}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${regData.access_token}`,
        },
        body: JSON.stringify({ message: "When is the tuition fee deadline?" }),
      });

      const bodyText = await chatRes.text();
      const events = parseSseEvents(bodyText);
      expect(events.filter((e) => e.event === "token").length).toBeGreaterThan(0);
      expect(events.find((e) => e.event === "done")?.data?.message_id).toBeTruthy();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
