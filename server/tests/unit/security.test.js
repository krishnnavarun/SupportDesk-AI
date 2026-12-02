import { describe, expect, it } from "vitest";
import {
  createAccessToken,
  createRefreshToken,
  hashPassword,
  hashToken,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
  verifyTokenHash,
} from "../../src/utils/security.js";

describe("Phase 2 Unit: Security & Token Helpers", () => {
  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("StrongPass123!");
    expect(hash).not.toBe("StrongPass123!");
    expect(await verifyPassword("StrongPass123!", hash)).toBe(true);
    expect(await verifyPassword("WrongPassword", hash)).toBe(false);
  });

  it("prevents access and refresh tokens from cross-verifying", () => {
    const access = createAccessToken("user1", "ws1", "admin");
    const refresh = createRefreshToken("user1", "ws1");

    const accessPayload = verifyAccessToken(access);
    expect(accessPayload.sub).toBe("user1");
    expect(accessPayload.workspace_id).toBe("ws1");
    expect(accessPayload.role).toBe("admin");

    const refreshPayload = verifyRefreshToken(refresh);
    expect(refreshPayload.sub).toBe("user1");
    expect(refreshPayload.workspace_id).toBe("ws1");

    expect(() => verifyRefreshToken(access)).toThrow();
    expect(() => verifyAccessToken(refresh)).toThrow();
  });

  it("verifies SHA-256 refresh token hashes in constant time", () => {
    const tokenA = createRefreshToken("user1", "ws1");
    const tokenB = createRefreshToken("user1", "ws1");
    const storedHash = hashToken(tokenA);

    expect(verifyTokenHash(tokenA, storedHash)).toBe(true);
    expect(verifyTokenHash(tokenB, storedHash)).toBe(false);
    expect(verifyTokenHash(tokenA, null)).toBe(false);
  });
});
