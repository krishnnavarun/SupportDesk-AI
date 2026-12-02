/**
 * Global error classes, async wrapper, and consistent `{ error, details }` responses.
 *
 * Why this exists:
 * Spec Section 5.11 requires every error response to follow `{ error, details }`.
 * Without a central error middleware, unhandled async rejections can crash Node
 * or leak internal stack traces to the browser.
 */

import { ZodError } from "zod";
import { logger } from "../config/logger.js";

export class AppError extends Error {
  /**
   * @param {string} message - Human-readable error message safe to show to clients
   * @param {number} [statusCode=400] - HTTP status code
   * @param {unknown} [details=null] - Optional structured details (e.g. validation fields)
   */
  constructor(message, statusCode = 400, details = null) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Wrap an async Express route handler so rejected promises automatically go to `errorHandler`.
 * @param {Function} fn
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Catch unknown routes and forward a clean 404 AppError.
 */
export function notFoundHandler(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

/**
 * Final Express error-handling middleware (must have 4 parameters: err, req, res, next).
 */
export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      details: err.details,
    });
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
      code: issue.code,
    }));
    return res.status(422).json({
      error: "Validation error",
      details,
    });
  }

  // Handle malformed JSON bodies sent by clients cleanly.
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({
      error: "Invalid JSON payload",
      details: null,
    });
  }

  // Handle Multer upload errors (e.g., file exceeds MAX_UPLOAD_MB).
  if (err?.name === "MulterError") {
    const statusCode = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(statusCode).json({
      error: err.message,
      details: { code: err.code, field: err.field ?? null },
    });
  }

  logger.error("Unhandled server error", {
    error: err?.message || String(err),
    stack: err?.stack,
  });

  return res.status(500).json({
    error: "Internal server error",
    details: null,
  });
}
