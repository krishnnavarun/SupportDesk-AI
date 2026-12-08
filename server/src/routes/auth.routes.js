/**
 * Auth routes: `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/me`.
 * Notice there is NO business logic here—routes validate input and call `auth.service.js`.
 */

import { Router } from "express";
import { env } from "../config/env.js";
import { authenticate } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, registerSchema } from "../schemas/auth.schema.js";
import * as authService from "../services/auth.service.js";
import {
  clearRefreshCookie,
  REFRESH_COOKIE_NAME,
  setRefreshCookie,
} from "../utils/security.js";

const router = Router();

const authLimiter = createRateLimiter({
  prefix: "auth",
  limit: env.AUTH_RATE_LIMIT_PER_MIN,
  windowSeconds: 60,
  keyFn: (req) => req.ip || "unknown",
});

router.post(
  "/register",
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { authData, refreshToken } = await authService.registerUser(req.body);
    setRefreshCookie(res, refreshToken);
    res.status(201).json(authData);
  })
);

router.post(
  "/login",
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { authData, refreshToken } = await authService.loginUser(req.body);
    setRefreshCookie(res, refreshToken);
    res.status(200).json(authData);
  })
);

router.post(
  "/refresh",
  authLimiter,
  asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    try {
      const { authData, refreshToken } = await authService.refreshSession(rawRefreshToken);
      setRefreshCookie(res, refreshToken);
      res.status(200).json(authData);
    } catch (err) {
      clearRefreshCookie(res);
      throw err;
    }
  })
);

router.post(
  "/logout",
  asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    await authService.logoutUser(rawRefreshToken);
    clearRefreshCookie(res);
    res.status(200).json({ message: "Logged out successfully." });
  })
);

router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const profile = await authService.getMeProfile(req.user);
    res.status(200).json(profile);
  })
);

export default router;
