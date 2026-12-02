import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, refreshAccessToken } from "../src/api/client.js";
import { useAuthStore } from "../src/store/authStore.js";

describe("Phase 3 Client: In-Memory Auth Store & Silent Refresh Mutex", () => {
  beforeEach(() => {
    useAuthStore.getState().clearSession();
    vi.restoreAllMocks();
  });

  it("stores access tokens only in memory and clears cleanly on logout", () => {
    useAuthStore.getState().setSession({
      access_token: "mem-token-123",
      user: { id: "u1", name: "Priya", role: "admin" },
      workspace: { id: "w1", name: "Demo College", slug: "demo-college" },
    });

    expect(useAuthStore.getState().accessToken).toBe("mem-token-123");
    expect(useAuthStore.getState().user.role).toBe("admin");

    useAuthStore.getState().clearSession();
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("deduplicates concurrent refresh calls into a single /auth/refresh request", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        access_token: "fresh-token-xyz",
        user: { id: "u1", role: "student" },
        workspace: { id: "w1", slug: "demo" },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    // Fire two refreshes at the exact same time; only ONE POST /auth/refresh should occur.
    const [t1, t2] = await Promise.all([refreshAccessToken(), refreshAccessToken()]);

    expect(t1).toBe("fresh-token-xyz");
    expect(t2).toBe("fresh-token-xyz");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().accessToken).toBe("fresh-token-xyz");
  });

  it("retries a 401 API request once after silently refreshing the access token", async () => {
    useAuthStore.getState().setSession({ access_token: "expired-token" });

    const fetchMock = vi
      .fn()
      // 1st call -> 401
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ error: "Token has expired.", details: null }),
      })
      // 2nd call -> /auth/refresh returns fresh token
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ access_token: "new-token-999" }),
      })
      // 3rd call -> retried GET /workspaces/me succeeds
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ id: "w1", name: "Sunrise College" }),
      });

    vi.stubGlobal("fetch", fetchMock);

    const data = await apiFetch("/workspaces/me");
    expect(data.name).toBe("Sunrise College");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
