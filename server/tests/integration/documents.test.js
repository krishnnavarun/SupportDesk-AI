import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("../../src/models/Document.model.js", async () => {
  const actual = await vi.importActual("../../src/models/Document.model.js");
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { ...actual, DocumentModel: createFakeCollectionModel() };
});

vi.mock("../../src/models/Chunk.model.js", async () => {
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { Chunk: createFakeCollectionModel() };
});

vi.mock("../../src/config/queue.js", () => ({
  enqueueIngestJob: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/ws/wsServer.js", () => ({
  publishWsEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/services/rag/embeddings.js", () => ({
  embedTextsInBatches: vi.fn(async (texts) => texts.map(() => [0.1, 0.2, 0.3])),
}));

import { createApp } from "../../src/app.js";
import { Chunk } from "../../src/models/Chunk.model.js";
import { DocumentModel } from "../../src/models/Document.model.js";
import { User } from "../../src/models/User.model.js";
import { Workspace } from "../../src/models/Workspace.model.js";
import { ingestDocumentJob } from "../../src/services/ingestion.service.js";

describe("Phase 4 Integration & Security: Documents Upload, Ingestion & Isolation", () => {
  let app;
  const createdFiles = [];

  beforeEach(() => {
    User.clear();
    Workspace.clear();
    DocumentModel.clear();
    Chunk.clear();
    app = createApp();
  });

  afterEach(async () => {
    for (const filePath of createdFiles.splice(0)) {
      await fs.unlink(filePath).catch(() => {});
    }
  });

  it("uploads a TXT document, runs idempotent ingestion, and prevents duplicates & cross-tenant access", async () => {
    // 1. Register College A (admin + student) and College B (admin).
    const adminA = await request(app).post("/auth/register").send({
      name: "Admin A",
      email: "admin@a.edu",
      password: "Password123!",
      workspace_name: "College A",
    });
    const tokenA = adminA.body.access_token;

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
    const tokenB = adminB.body.access_token;

    // 2. Student cannot upload documents (403).
    const studentUpload = await request(app)
      .post("/documents")
      .set("Authorization", `Bearer ${studentA.body.access_token}`)
      .attach("files", Buffer.from("Hostel gates close at 9 PM."), "hostel.txt");
    expect(studentUpload.status).toBe(403);

    // 3. Admin A uploads a TXT circular.
    const uploadRes = await request(app)
      .post("/documents")
      .set("Authorization", `Bearer ${tokenA}`)
      .field("category", "hostel")
      .attach("files", Buffer.from("Hostel gates close at 9 PM. Quiet hours start at 10 PM."), "hostel.txt");

    expect(uploadRes.status).toBe(202);
    const doc = uploadRes.body.documents[0];
    expect(doc.status).toBe("queued");
    createdFiles.push(DocumentModel._docs[0].storage_path);

    // 4. Duplicate file hash in the same workspace is rejected (409).
    const dupRes = await request(app)
      .post("/documents")
      .set("Authorization", `Bearer ${tokenA}`)
      .attach("files", Buffer.from("Hostel gates close at 9 PM. Quiet hours start at 10 PM."), "hostel-copy.txt");
    expect(dupRes.status).toBe(409);

    // 5. Run ingestion job twice to verify idempotency (no duplicate chunks).
    await ingestDocumentJob(doc.id, adminA.body.workspace.id);
    await ingestDocumentJob(doc.id, adminA.body.workspace.id);

    const readyDoc = await request(app)
      .get(`/documents/${doc.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(readyDoc.status).toBe(200);
    expect(readyDoc.body.status).toBe("ready");
    expect(readyDoc.body.chunk_count).toBe(Chunk._docs.length);

    // 6. Cross-tenant isolation: Admin B cannot read, reindex, or delete College A's document.
    expect(
      (await request(app).get(`/documents/${doc.id}`).set("Authorization", `Bearer ${tokenB}`)).status
    ).toBe(404);
    expect(
      (await request(app).post(`/documents/${doc.id}/reindex`).set("Authorization", `Bearer ${tokenB}`)).status
    ).toBe(404);
    expect(
      (await request(app).delete(`/documents/${doc.id}`).set("Authorization", `Bearer ${tokenB}`)).status
    ).toBe(404);

    // 7. Admin A deletes document -> also deletes chunks.
    const delRes = await request(app)
      .delete(`/documents/${doc.id}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(delRes.status).toBe(204);
    expect(Chunk._docs.length).toBe(0);
  });

  it("handles ingestion failure gracefully without crashing", async () => {
    const tmpMissing = path.join(os.tmpdir(), `missing-${Date.now()}.txt`);
    const doc = await DocumentModel.create({
      workspace_id: "65f111111111111111111111",
      filename: "missing.txt",
      storage_path: tmpMissing,
      title: "Missing",
      status: "queued",
      uploaded_by: "65f222222222222222222222",
      file_hash: "abc",
    });

    await expect(
      ingestDocumentJob(String(doc._id), "65f111111111111111111111")
    ).rejects.toThrow();

    const updated = await DocumentModel.findOne({ _id: doc._id });
    expect(updated.status).toBe("failed");
    expect(updated.error).toBeTruthy();
  });
});
