import { apiFetch } from "./client.js";

export function listTicketsApi(params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "" && v !== "all") {
      qs.set(k, String(v));
    }
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch(`/tickets${suffix}`);
}

export function listAssigneesApi() {
  return apiFetch("/tickets/assignees");
}

export function createTicketApi(payload) {
  return apiFetch("/tickets", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTicketApi(ticketId, payload) {
  return apiFetch(`/tickets/${ticketId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
