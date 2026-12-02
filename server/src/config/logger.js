/**
 * Structured logger with per-request correlation IDs (`AsyncLocalStorage`).
 *
 * - In `development`: formats clean, colorized, aligned terminal lines so logs are
 *   easy to read while learning and debugging.
 * - In `production` / `test`: emits single-line JSON for log aggregators.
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

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  gray: "\x1b[90m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
};

const LEVEL_COLOR = {
  debug: ANSI.gray,
  info: ANSI.cyan,
  warn: ANSI.yellow,
  error: ANSI.red,
};

function colorStatus(statusCode) {
  if (statusCode >= 500) return `${ANSI.red}${statusCode}${ANSI.reset}`;
  if (statusCode >= 400) return `${ANSI.yellow}${statusCode}${ANSI.reset}`;
  if (statusCode >= 300) return `${ANSI.cyan}${statusCode}${ANSI.reset}`;
  return `${ANSI.green}${statusCode}${ANSI.reset}`;
}

function formatPrettyLine(payload, extra) {
  const time = payload.timestamp.slice(11, 19); // HH:MM:SS
  const levelLabel = payload.level.toUpperCase().padEnd(5);
  const levelColor = LEVEL_COLOR[payload.level] || ANSI.cyan;
  const shortReqId =
    payload.request_id === "-" ? "--------" : String(payload.request_id).slice(0, 8);

  const { status_code, duration_ms, ...rest } = extra;

  const parts = [
    `${ANSI.gray}${time}${ANSI.reset}`,
    `${levelColor}${ANSI.bold}${levelLabel}${ANSI.reset}`,
    `${ANSI.magenta}[${shortReqId}]${ANSI.reset}`,
    payload.message,
  ];

  if (status_code !== undefined) {
    parts.push(colorStatus(status_code));
  }
  if (duration_ms !== undefined) {
    parts.push(`${ANSI.gray}${duration_ms}ms${ANSI.reset}`);
  }

  const extraPairs = Object.entries(rest).map(
    ([key, val]) => `${ANSI.gray}${key}=${typeof val === "string" ? val : JSON.stringify(val)}${ANSI.reset}`
  );
  if (extraPairs.length > 0) {
    parts.push(`(${extraPairs.join(", ")})`);
  }

  return parts.join("  ");
}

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

  const line =
    env.ENVIRONMENT === "development"
      ? formatPrettyLine(payload, extra)
      : JSON.stringify(payload);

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
