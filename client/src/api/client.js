/**
 * Central HTTP client with automatic Bearer token injection and silent refresh mutex.
 *
 * Why a `refreshInFlight` mutex?
 * Our backend uses single-use refresh token rotation. If two React Query hooks fire
 * at the exact same moment with an expired access token, sending TWO `/auth/refresh`
 * calls would trip reuse detection! Sharing one `refreshInFlight` promise ensures
 * only ONE `/auth/refresh` call runs, and all waiting requests receive the new token.
 */

import { useAuthStore } from "../store/authStore.js";

export const API_BASE_URL =
  import.meta.env?.VITE_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

let refreshInFlight = null;

/**
 * Exchange the httpOnly refresh cookie for a fresh access token (deduplicated).
 * @returns {Promise<string | null>}
 */
export async function refreshAccessToken() {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });

      if (!res.ok) {
        useAuthStore.getState().clearSession();
        return null;
      }

      const data = await res.json();
      useAuthStore.getState().setSession(data);
      return data.access_token;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Perform an API call against the Express backend.
 * Automatically attaches `Authorization: Bearer <accessToken>` and retries once after
 * silent refresh on 401.
 */
export async function apiFetch(path, options = {}, { skipAuthRefresh = false } = {}) {
  const { accessToken } = useAuthStore.getState();
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;

  const headers = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers || {}),
  };

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const perform = (hdrs) =>
    fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: hdrs,
      credentials: "include",
    });

  let res = await perform(headers);

  if (res.status === 401 && !skipAuthRefresh) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      res = await perform({ ...headers, Authorization: `Bearer ${newToken}` });
    }
  }

  if (res.status === 204) {
    return null;
  }

  const contentType = res.headers.get("content-type") || "";
  const body = contentType.includes("application/json")
    ? await res.json()
    : await res.text();

  if (!res.ok) {
    const message =
      (typeof body === "object" && body?.error) ||
      `Request failed with status ${res.status}`;
    const details = typeof body === "object" ? body?.details ?? null : null;
    throw new ApiError(message, res.status, details);
  }

  return body;
}
