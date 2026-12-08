import { apiFetch } from "./client.js";

export function getAnalyticsSummaryApi(range = "7d") {
  return apiFetch(`/analytics/summary?range=${encodeURIComponent(range)}`);
}
