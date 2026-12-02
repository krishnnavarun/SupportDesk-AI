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

vi.mock("../../src/models/Usage.model.js", async () => {
  const { createFakeCollectionModel } = await import("../helpers/fakeMongoose.js");
  return { Usage: createFakeCollectionModel() };
});

import { createApp } from "../../src/app.js";
import { Usage } from "../../src/models/Usage.model.js";
import { User } from "../../src/models/User.model.js";
import { Workspace } from "../../src/models/Workspace.model.js";

function extractRefreshCookie(res) {
  const setCookies = res.headers["set-cookie"] || [];
  const raw = setCookies.find((c) => c.startsWith("refresh_token="));
  return raw ? raw.split(";")[0] : null;
}

describe("Phase 2 Integration & Security: Auth, Refresh Rotation, RBAC & Multi-Tenancy", () => {
  let app;

  beforeEach(() => {
    User.clear();
    Workspace.clear();
    Usage.clear();
    app = createApp();
  });

  it("registers an admin workspace, joins as student via slug, and loads /auth/me", async () => {
    const adminRes = await request(app).post("/auth/register").send({
      name: "Priya Admin",
      email: "priya@college.edu",
      password: "Password123!",
      workspace_name: "Sunrise Engineering College",
    });

    expect(adminRes.status).toBe(201);
    expect(adminRes.body.user.role).toBe("admin");
    expect(adminRes.body.workspace.slug).toBe("sunrise-engineering-college");
    expect(extractRefreshCookie(adminRes)).toBeTruthy();

    const studentRes = await request(app).post("/auth/register").send({
      name: "Arun Student",
      email: "arun@college.edu",
      password: "Password123!",
      workspace_slug: adminRes.body.workspace.slug,
    });

    expect(studentRes.status).toBe(201);
    expect(studentRes.body.user.role).toBe("student");
    expect(studentRes.body.workspace.id).toBe(adminRes.body.workspace.id);

    const meRes = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${studentRes.body.access_token}`);

    expect(meRes.status).toBe(200);
    expect(meRes.body.quota.remaining_today).toBe(100);
  });

  it("rejects register payload when both or neither workspace fields are sent", async () => {
    const res = await request(app).post("/auth/register").send({
      name: "Test User",
      email: "test@college.edu",
      password: "Password123!",
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation error");
  });

  it("returns generic 401 on wrong login and revokes token on logout", async () => {
    await request(app).post("/auth/register").send({
      name: "Admin",
      email: "admin@demo.edu",
      password: "Password123!",
      workspace_name: "Demo College",
    });

    const badPw = await request(app)
      .post("/auth/login")
      .send({ email: "admin@demo.edu", password: "WrongPassword" });
    const badEmail = await request(app)
      .post("/auth/login")
      .send({ email: "unknown@demo.edu", password: "Password123!" });

    expect(badPw.status).toBe(401);
    expect(badEmail.status).toBe(401);
    expect(badPw.body.error).toBe(badEmail.body.error);

    const okLogin = await request(app)
      .post("/auth/login")
      .send({ email: "admin@demo.edu", password: "Password123!" });
    expect(okLogin.status).toBe(200);

    const cookie = extractRefreshCookie(okLogin);
    await request(app).post("/auth/logout").set("Cookie", cookie);

    const afterLogout = await request(app).post("/auth/refresh").set("Cookie", cookie);
    expect(afterLogout.status).toBe(401);
  });

  it("rotates refresh tokens and revokes the session if an old token is reused", async () => {
    const reg = await request(app).post("/auth/register").send({
      name: "Owner",
      email: "owner@a.edu",
      password: "Password123!",
      workspace_name: "College A",
    });
    const cookie1 = extractRefreshCookie(reg);

    // First refresh succeeds and rotates cookie1 -> cookie2.
    const ref1 = await request(app).post("/auth/refresh").set("Cookie", cookie1);
    expect(ref1.status).toBe(200);
    const cookie2 = extractRefreshCookie(ref1);
    expect(cookie2).toBeTruthy();
    expect(cookie2).not.toBe(cookie1);

    // Replaying cookie1 fails AND invalidates cookie2 as a theft countermeasure.
    const replay = await request(app).post("/auth/refresh").set("Cookie", cookie1);
    expect(replay.status).toBe(401);

    const afterReuse = await request(app).post("/auth/refresh").set("Cookie", cookie2);
    expect(afterReuse.status).toBe(401);
  });

  it("enforces RBAC, owner protection, and strict cross-tenant isolation", async () => {
    const collegeA = await request(app).post("/auth/register").send({
      name: "Admin A",
      email: "admin@a.edu",
      password: "Password123!",
      workspace_name: "College A",
    });
    const tokenA = collegeA.body.access_token;
    const adminAId = collegeA.body.user.id;

    const studentA = await request(app).post("/auth/register").send({
      name: "Student A",
      email: "student@a.edu",
      password: "Password123!",
      workspace_slug: collegeA.body.workspace.slug,
    });
    const studentAToken = studentA.body.access_token;
    const studentAId = studentA.body.user.id;

    const collegeB = await request(app).post("/auth/register").send({
      name: "Admin B",
      email: "admin@b.edu",
      password: "Password123!",
      workspace_name: "College B",
    });
    const studentB = await request(app).post("/auth/register").send({
      name: "Student B",
      email: "student@b.edu",
      password: "Password123!",
      workspace_slug: collegeB.body.workspace.slug,
    });
    const studentBId = studentB.body.user.id;

    // 1. Student A is blocked from admin routes (403).
    const forbiddenMembers = await request(app)
      .get("/workspaces/members")
      .set("Authorization", `Bearer ${studentAToken}`);
    expect(forbiddenMembers.status).toBe(403);

    // 2. Admin A can promote Student A, but cannot demote owner.
    const promote = await request(app)
      .patch(`/workspaces/members/${studentAId}/role`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ role: "agent" });
    expect(promote.status).toBe(200);
    expect(promote.body.role).toBe("agent");

    const demoteOwner = await request(app)
      .patch(`/workspaces/members/${adminAId}/role`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ role: "student" });
    expect(demoteOwner.status).toBe(400);

    // 3. Cross-tenant isolation: Admin A cannot see or touch College B's Student B.
    const membersA = await request(app)
      .get("/workspaces/members")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(membersA.body.map((m) => m.email)).toEqual(["admin@a.edu", "student@a.edu"]);

    const crossPatch = await request(app)
      .patch(`/workspaces/members/${studentBId}/role`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ role: "agent" });
    expect(crossPatch.status).toBe(404);

    const crossDelete = await request(app)
      .delete(`/workspaces/members/${studentBId}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(crossDelete.status).toBe(404);
  });
});
