/**
 * Workspace & member management API functions.
 */

import { apiFetch } from "./client.js";

export function getMyWorkspaceApi() {
  return apiFetch("/workspaces/me");
}

export function updateMyWorkspaceApi(payload) {
  return apiFetch("/workspaces/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function listMembersApi() {
  return apiFetch("/workspaces/members");
}

export function updateMemberRoleApi(memberId, role) {
  return apiFetch(`/workspaces/members/${memberId}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export function removeMemberApi(memberId) {
  return apiFetch(`/workspaces/members/${memberId}`, {
    method: "DELETE",
  });
}
