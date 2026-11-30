/**
 * Structured JSON logger with per-request correlation IDs (`AsyncLocalStorage`).
 *
 * Why this exists:
 * When multiple students call the API at the same time, plain `console.log` lines
 * from different requests get mixed together. Node's built-in `AsyncLocalStorage`
 * automatically carries each request's `requestId` across every `await`, so every
 * JSON log line during that request includes the exact `requestId`.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { env } from "./env.js";

export const requestStorage = new AsyncLocalStorage();

const LEVEL_RANK = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function shouldLog(level) {
  const currentRank = LEVEL_RANK[env.LOG_LEVEL] ?? LEVEL_RANK.info;
  return (LEVEL_RANK[level] ?? LEVEL_RANK.info) >= currentRank;
}

function writeLog(level, message, extra = {}) {
  if (!shouldLog(level)) return;

  const store = requestStorage.getStore();
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    request_id: store?.requestId ?? "-",
    message,
    ...extra,
  };

  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message, extra) => writeLog("debug", message, extra),
  info: (message, extra) => writeLog("info", message, extra),
  warn: (message, extra) => writeLog("warn", message, extra),
  error: (message, extra) => writeLog("error", message, extra),
};
