/**
 * Zod validation schemas for `/workspaces/*` endpoints.
 */

import { z } from "zod";
import { USER_ROLES } from "../models/User.model.js";

export const workspaceUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  settings: z
    .object({
      assistant_name: z.string().trim().min(2).max(60).optional(),
      welcome_message: z.string().trim().min(2).max(300).optional(),
      brand_color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color like #2563eb")
        .optional(),
      escalation_keywords: z.array(z.string().trim().min(1)).max(50).optional(),
      sensitive_actions: z.array(z.string().trim().min(1)).max(50).optional(),
      allowed_origins: z.array(z.string().trim().min(1)).max(30).optional(),
    })
    .optional(),
});

export const memberRoleUpdateSchema = z.object({
  role: z.enum(USER_ROLES),
});
