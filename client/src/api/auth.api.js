/**
 * Authentication API functions.
 */

import { apiFetch } from "./client.js";

export function registerApi(payload) {
  return apiFetch(
    "/auth/register",
    { method: "POST", body: JSON.stringify(payload) },
    { skipAuthRefresh: true }
  );
}

export function loginApi(payload) {
  return apiFetch(
    "/auth/login",
    { method: "POST", body: JSON.stringify(payload) },
    { skipAuthRefresh: true }
  );
}

export function logoutApi() {
  return apiFetch("/auth/logout", { method: "POST" }, { skipAuthRefresh: true });
}

export function getMeApi() {
  return apiFetch("/auth/me");
}
