/**
 * Zod validation schemas for `/auth/*` endpoints.
 */

import { z } from "zod";

export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
    email: z.string().trim().email("Invalid email address").toLowerCase(),
    password: z.string().min(8, "Password must be at least 8 characters").max(128),
    workspace_name: z.string().trim().min(2).max(100).optional(),
    workspace_slug: z.string().trim().min(3).max(60).toLowerCase().optional(),
  })
  .superRefine((data, ctx) => {
    const hasName = Boolean(data.workspace_name);
    const hasSlug = Boolean(data.workspace_slug);

    if (hasName === hasSlug) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["workspace_name"],
        message:
          "Provide exactly one of 'workspace_name' (create college) or 'workspace_slug' (join college).",
      });
    }
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Invalid email address").toLowerCase(),
  password: z.string().min(1, "Password is required").max(128),
});
