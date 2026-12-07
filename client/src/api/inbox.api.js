import { apiFetch } from "./client.js";

export function listInboxApi({ status = "all", priority = "all" } = {}) {
  const qs = new URLSearchParams();
  if (status && status !== "all") qs.set("status", status);
  if (priority && priority !== "all") qs.set("priority", priority);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch(`/inbox${suffix}`);
}

export function claimConversationApi(conversationId) {
  return apiFetch(`/conversations/${conversationId}/claim`, { method: "POST" });
}

export function releaseConversationApi(conversationId) {
  return apiFetch(`/conversations/${conversationId}/release`, { method: "POST" });
}

export function resolveConversationApi(conversationId) {
  return apiFetch(`/conversations/${conversationId}/resolve`, { method: "POST" });
}

export function sendAgentReplyApi(conversationId, payload) {
  return apiFetch(`/conversations/${conversationId}/messages`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function generateDraftReplyApi(conversationId) {
  return apiFetch(`/conversations/${conversationId}/draft`, { method: "POST" });
}
