import { useEffect, useRef } from "react";
import { API_BASE_URL } from "../api/client.js";
import { useAuthStore } from "../store/authStore.js";

/**
 * Subscribe to real-time backend WebSocket events (`/ws?token=...`).
 */
export function useWebSocket(onEvent) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!accessToken) return undefined;

    const wsBase = API_BASE_URL.replace(/^http/i, "ws");
    const ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(accessToken)}`);

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        onEventRef.current?.(parsed);
      } catch {
        // Ignore non-JSON frames.
      }
    };

    return () => {
      ws.close();
    };
  }, [accessToken]);
}
