/**
 * Express application factory (`createApp`).
 *
 * Keeping `app.js` separate from `server.js` (which opens ports and DB connections)
 * lets our Vitest + Supertest tests import `createApp()` directly without starting
 * a live TCP server.
 */

import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { requestContext } from "./middleware/requestContext.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import approvalsRoutes from "./routes/approvals.routes.js";
import authRoutes from "./routes/auth.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import conversationsRoutes from "./routes/conversations.routes.js";
import documentsRoutes from "./routes/documents.routes.js";
import healthRoutes from "./routes/health.routes.js";
import inboxRoutes from "./routes/inbox.routes.js";
import ticketsRoutes from "./routes/tickets.routes.js";
import widgetRoutes from "./routes/widget.routes.js";
import workspacesRoutes from "./routes/workspaces.routes.js";

export function createApp() {
  const app = express();

  // 1. Security headers (allow cross-origin widget/API fetches cleanly).
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  // 2. CORS: allow the React app (with httpOnly cookies) and configured origins;
  //    `/widget/*` allows any browser origin and enforces per-workspace `allowed_origins`.
  app.use("/widget", cors({ origin: true }));
  app.use(
    cors({
      origin: env.allowedOriginsList,
      credentials: true,
    })
  );

  // 3. Parse JSON bodies and cookies before routes run.
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  // 4. Attach per-request correlation ID and JSON request timing logs.
  app.use(requestContext);

  // 5. Register routes.
  app.use(healthRoutes);
  app.use("/auth", authRoutes);
  app.use("/workspaces", workspacesRoutes);
  app.use("/documents", documentsRoutes);
  app.use("/chat", chatRoutes);
  app.use(conversationsRoutes);
  app.use(inboxRoutes);
  app.use("/tickets", ticketsRoutes);
  app.use("/approvals", approvalsRoutes);
  app.use("/analytics", analyticsRoutes);
  app.use("/widget", widgetRoutes);

  // 6. 404 + global error handler must come LAST.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
