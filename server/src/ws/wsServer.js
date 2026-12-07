/**
 * WebSocket connection manager (`/ws`) + Redis Pub/Sub bridge.
 *
 * Why Redis Pub/Sub?
 * The BullMQ ingestion worker runs in its own Node process (`npm run worker`),
 * separate from the Express HTTP/WS server (`npm run dev`). Publishing status
 * updates to Redis lets the worker push live `document_status` events straight to
 * connected admins' browsers!
 */

import { WebSocket, WebSocketServer } from "ws";
import { logger } from "../config/logger.js";
import { getRedisClient } from "../config/redis.js";
import { verifyAccessToken } from "../utils/security.js";

export const WS_EVENTS_CHANNEL = "ws:events";

// Maps roomName -> Set<WebSocket>
const rooms = new Map();
let wss = null;
let subClient = null;

function joinRoom(roomName, socket) {
  if (!rooms.has(roomName)) {
    rooms.set(roomName, new Set());
  }
  rooms.get(roomName).add(socket);
  socket._rooms.add(roomName);
}

function leaveAllRooms(socket) {
  for (const roomName of socket._rooms || []) {
    const members = rooms.get(roomName);
    if (members) {
      members.delete(socket);
      if (members.size === 0) rooms.delete(roomName);
    }
  }
}

export function broadcastToRoom(roomName, event, data) {
  const members = rooms.get(roomName);
  if (!members || members.size === 0) return;

  const payload = JSON.stringify({ event, data });
  for (const client of members) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

/**
 * Publish a WebSocket event through Redis so both the API server and separate
 * BullMQ worker processes can notify connected browser clients.
 */
export async function publishWsEvent({ room, event, data }) {
  try {
    const redis = getRedisClient();
    await redis.publish(WS_EVENTS_CHANNEL, JSON.stringify({ room, event, data }));
  } catch (err) {
    logger.warn("Failed to publish WS event", { event, error: err.message });
  }
}

/**
 * Attach `/ws` WebSocket server to the HTTP server and subscribe to Redis Pub/Sub.
 */
export async function initWebSocketServer(httpServer) {
  wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", (socket, req) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const token = url.searchParams.get("token");
      if (!token) {
        socket.close(4001, "Missing access token");
        return;
      }

      const payload = verifyAccessToken(token);
      socket._user = {
        id: payload.sub,
        workspaceId: payload.workspace_id,
        role: payload.role,
      };
      socket._rooms = new Set();

      // Personal user room + staff workspace room (for admins/agents).
      joinRoom(`user:${payload.workspace_id}:${payload.sub}`, socket);
      if (payload.role === "admin" || payload.role === "agent") {
        joinRoom(`staff:${payload.workspace_id}`, socket);
      }

      socket.on("message", (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          if (msg.type === "join_conversation" && msg.conversationId) {
            joinRoom(`conv:${payload.workspace_id}:${msg.conversationId}`, socket);
          } else if (msg.type === "typing" && msg.conversationId) {
            const convRoom = `conv:${payload.workspace_id}:${msg.conversationId}`;
            broadcastToRoom(convRoom, "typing", {
              conversation_id: msg.conversationId,
              user_id: payload.sub,
              role: payload.role,
              is_typing: Boolean(msg.isTyping),
            });
          }
        } catch {
          // Ignore malformed client frames.
        }
      });

      socket.on("close", () => leaveAllRooms(socket));
    } catch {
      socket.close(4001, "Invalid access token");
    }
  });

  // Subscribe to Redis Pub/Sub channel so worker events reach connected browsers.
  const baseRedis = getRedisClient();
  subClient = baseRedis.duplicate();
  await subClient.connect();
  await subClient.subscribe(WS_EVENTS_CHANNEL, (rawMessage) => {
    try {
      const { room, event, data } = JSON.parse(rawMessage);
      if (room && event) {
        broadcastToRoom(room, event, data);
      }
    } catch (err) {
      logger.warn("Malformed Redis WS pub/sub payload", { error: err.message });
    }
  });

  logger.info("WebSocket server ready on /ws");
}

export async function closeWebSocketServer() {
  if (subClient && subClient.isOpen) {
    await subClient.unsubscribe(WS_EVENTS_CHANNEL);
    await subClient.quit();
    subClient = null;
  }
  if (wss) {
    wss.close();
    wss = null;
  }
  rooms.clear();
}
