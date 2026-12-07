import { apiFetch } from "./client.js";

export function listApprovalsApi(status = "pending") {
  const qs = status ? `?status=${encodeURIComponent(status)}` : "";
  return apiFetch(`/approvals${qs}`);
}

export function approveActionApi(approvalId, note) {
  return apiFetch(`/approvals/${approvalId}/approve`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

export function rejectActionApi(approvalId, note) {
  return apiFetch(`/approvals/${approvalId}/reject`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}
