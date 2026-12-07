import { useAuthStore } from "../store/authStore.js";
import { API_BASE_URL, ApiError, apiFetch, refreshAccessToken } from "./client.js";

export function listConversationsApi() {
  return apiFetch("/conversations");
}

export function getConversationApi(conversationId) {
  return apiFetch(`/conversations/${conversationId}`);
}

export function rateMessageApi(messageId, payload) {
  return apiFetch(`/messages/${messageId}/rating`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function escalateConversationApi(conversationId) {
  return apiFetch(`/conversations/${conversationId}/escalate`, {
    method: "POST",
  });
}

/**
 * Send a chat message and read the Server-Sent Events (SSE) stream token by token.
 */
export async function streamChatApi({ conversationId, message, onEvent }) {
  const sendFetch = (token) =>
    fetch(`${API_BASE_URL}/chat`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        ...(conversationId ? { conversation_id: conversationId } : {}),
        message,
      }),
    });

  let token = useAuthStore.getState().accessToken;
  let res = await sendFetch(token);

  if (res.status === 401) {
    token = await refreshAccessToken();
    if (token) {
      res = await sendFetch(token);
    }
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new ApiError(
      errBody.error || `Chat request failed (${res.status})`,
      res.status,
      errBody.details ?? null
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() || "";

    for (const block of blocks) {
      if (!block.trim()) continue;
      let eventName = "message";
      let dataStr = "";

      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          dataStr += line.slice(5).trim();
        }
      }

      if (dataStr) {
        try {
          onEvent?.(eventName, JSON.parse(dataStr));
        } catch {
          // Ignore malformed SSE event line.
        }
      }
    }
  }
}
