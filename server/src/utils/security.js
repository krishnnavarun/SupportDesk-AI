/**
 * Password hashing, JWT signing/verification, and httpOnly refresh-cookie helpers.
 *
 * Why two separate tokens & secrets?
 * - Access token (15m): lives in React memory, sent in `Authorization: Bearer ...`.
 * - Refresh token (7d): lives in an `httpOnly` cookie scoped to `/auth` so browser
 *   JavaScript cannot read it. Uses a separate secret (`JWT_REFRESH_SECRET`) and
 *   `type: "refresh"` claim so tokens cannot be swapped.
 */

import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AppError } from "../middleware/errorHandler.js";

export const REFRESH_COOKIE_NAME = "refresh_token";
const BCRYPT_ROUNDS = 10;
const MAX_BCRYPT_BYTES = 72;

/**
 * Hash a plaintext password with bcrypt.
 * @param {string} plainPassword
 * @returns {Promise<string>}
 */
export async function hashPassword(plainPassword) {
  if (Buffer.byteLength(plainPassword, "utf8") > MAX_BCRYPT_BYTES) {
    throw new AppError("Password must be at most 72 bytes long.", 422);
  }
  return bcrypt.hash(plainPassword, BCRYPT_ROUNDS);
}

/**
 * Compare a plaintext password with a stored bcrypt hash.
 * @param {string} plainPassword
 * @param {string} passwordHash
 * @returns {Promise<boolean>}
 */
export async function verifyPassword(plainPassword, passwordHash) {
  if (Buffer.byteLength(plainPassword, "utf8") > MAX_BCRYPT_BYTES) {
    return false;
  }
  return bcrypt.compare(plainPassword, passwordHash);
}

/**
 * Compute SHA-256 hex digest of a high-entropy refresh JWT.
 * Why SHA-256 instead of bcrypt? JWTs exceed bcrypt's 72-byte limit and already
 * contain >128 bits of random entropy (`jti` + HMAC signature).
 * @param {string} token
 * @returns {string}
 */
export function hashToken(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Constant-time comparison between a refresh token and its stored SHA-256 hash.
 * @param {string} rawToken
 * @param {string | null | undefined} expectedHash
 * @returns {boolean}
 */
export function verifyTokenHash(rawToken, expectedHash) {
  if (!expectedHash) return false;
  const actualBuf = Buffer.from(hashToken(rawToken), "utf8");
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Create a short-lived JWT access token containing `sub`, `workspace_id`, and `role`.
 */
export function createAccessToken(userId, workspaceId, role) {
  return jwt.sign(
    {
      sub: String(userId),
      workspace_id: String(workspaceId),
      role,
      type: "access",
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: `${env.ACCESS_TOKEN_MINUTES}m` }
  );
}

/**
 * Create a 7-day JWT refresh token with a unique `jti` so every rotation produces a new hash.
 */
export function createRefreshToken(userId, workspaceId) {
  return jwt.sign(
    {
      sub: String(userId),
      workspace_id: String(workspaceId),
      type: "refresh",
      jti: crypto.randomUUID(),
    },
    env.JWT_REFRESH_SECRET,
    { expiresIn: `${env.REFRESH_TOKEN_DAYS}d` }
  );
}

function decodeToken(token, secret, expectedType) {
  let payload;
  try {
    payload = jwt.verify(token, secret);
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      throw new AppError("Token has expired.", 401);
    }
    throw new AppError("Invalid authentication token.", 401);
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    payload.type !== expectedType ||
    !payload.sub ||
    !payload.workspace_id
  ) {
    throw new AppError("Invalid authentication token.", 401);
  }

  return payload;
}

/**
 * Verify and decode an access token, throwing 401 on any invalid or expired token.
 */
export function verifyAccessToken(token) {
  return decodeToken(token, env.JWT_ACCESS_SECRET, "access");
}

/**
 * Verify and decode a refresh token, throwing 401 on any invalid or expired token.
 */
export function verifyRefreshToken(token) {
  return decodeToken(token, env.JWT_REFRESH_SECRET, "refresh");
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: env.isProduction ? "none" : "lax",
    path: "/auth",
  };
}

/**
 * Store the refresh token inside an `httpOnly` cookie scoped to `/auth`.
 */
export function setRefreshCookie(res, refreshToken) {
  const maxAgeMs = env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000;
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...cookieOptions(),
    maxAge: maxAgeMs,
  });
}

/**
 * Clear the refresh token cookie from the browser.
 */
export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions());
}
