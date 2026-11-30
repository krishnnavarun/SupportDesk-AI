/**
 * Request correlation middleware.
 *
 * Assigns a unique `X-Request-ID` to every incoming HTTP request, stores it in
 * `AsyncLocalStorage` so all logs share the same ID, and records request duration.
 */

import crypto from "node:crypto";
import { logger, requestStorage } from "../config/logger.js";

export function requestContext(req, res, next) {
  const requestId = req.get("X-Request-ID") || crypto.randomUUID().replaceAll("-", "");
  const start = performance.now();

  res.setHeader("X-Request-ID", requestId);
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  res.on("finish", () => {
    const durationMs = Math.round((performance.now() - start) * 100) / 100;
    requestStorage.run({ requestId }, () => {
      logger.info(`${req.method} ${req.originalUrl} completed`, {
        status_code: res.statusCode,
        duration_ms: durationMs,
      });
    });
  });

  // Run the rest of the Express pipeline inside this request's AsyncLocalStorage context.
  requestStorage.run({ requestId }, () => next());
}
