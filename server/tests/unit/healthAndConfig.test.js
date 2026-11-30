import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/config/db.js", () => ({
  pingDB: vi.fn(),
}));

vi.mock("../../src/config/redis.js", () => ({
  pingRedis: vi.fn(),
}));

import { createApp } from "../../src/app.js";
import { pingDB } from "../../src/config/db.js";
import { parseAllowedOrigins } from "../../src/config/env.js";
import { pingRedis } from "../../src/config/redis.js";
import { AppError, errorHandler } from "../../src/middleware/errorHandler.js";

describe("Phase 1: Config, Health, Readiness & Error Envelope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parses comma-separated origins and appends CLIENT_URL without duplicates", () => {
    const origins = parseAllowedOrigins(
      "http://localhost:5173, https://college.edu ",
      "http://localhost:5173"
    );
    expect(origins).toEqual(["http://localhost:5173", "https://college.edu"]);
  });

  it("GET /health returns 200 ok with X-Request-ID and security headers", async () => {
    const app = createApp();
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBe("SupportDesk AI");
    expect(res.headers["x-request-id"]).toBeTruthy();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("GET /ready returns 200 when both MongoDB and Redis are up", async () => {
    pingDB.mockResolvedValueOnce(true);
    pingRedis.mockResolvedValueOnce(true);

    const app = createApp();
    const res = await request(app).get("/ready");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: "ready",
      checks: { mongodb: "up", redis: "up" },
    });
  });

  it("GET /ready returns 503 degraded when Redis or MongoDB is down", async () => {
    pingDB.mockResolvedValueOnce(true);
    pingRedis.mockResolvedValueOnce(false);

    const app = createApp();
    const res = await request(app).get("/ready");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      status: "degraded",
      checks: { mongodb: "up", redis: "down" },
    });
  });

  it("unknown routes return standardized { error, details } 404 JSON", async () => {
    const app = createApp();
    const res = await request(app).get("/does-not-exist");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: "Route not found: GET /does-not-exist",
      details: null,
    });
  });

  it("errorHandler formats AppError into { error, details }", () => {
    const err = new AppError("Workspace not found", 404, { slug: "abc" });
    const jsonMock = vi.fn();
    const statusMock = vi.fn(() => ({ json: jsonMock }));

    errorHandler(err, {}, { status: statusMock }, () => {});

    expect(statusMock).toHaveBeenCalledWith(404);
    expect(jsonMock).toHaveBeenCalledWith({
      error: "Workspace not found",
      details: { slug: "abc" },
    });
  });
});
