/**
 * Environment configuration validated with Zod at startup.
 *
 * Why this exists:
 * Instead of scattering `process.env.MONGO_URI` across files (and silently getting
 * `undefined` or `"15"` as a string instead of a number), we validate every env var
 * once at boot. If a required setting is malformed, the app fails immediately with
 * a clear message.
 */

import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  APP_NAME: z.string().default("SupportDesk AI"),
  APP_VERSION: z.string().default("0.1.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  ENVIRONMENT: z
    .enum(["development", "staging", "production", "test"])
    .default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),

  // --- Database & Cache ---
  MONGO_URI: z
    .string()
    .min(1)
    .default("mongodb://127.0.0.1:27017/supportdesk_ai"),
  MONGO_DB_NAME: z.string().min(1).default("supportdesk_ai"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),

  // --- Auth & Security ---
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("dev-only-access-secret-change-in-production"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default("dev-only-refresh-secret-change-in-production"),
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).default(7),

  // --- AI / LLM (Groq default, Gemini optional) & RAG Embeddings ---
  LLM_PROVIDER: z.enum(["groq", "gemini"]).default("groq"),
  GROQ_API_KEY: z.string().default(""),
  GOOGLE_API_KEY: z.string().default(""),
  LLM_MODEL: z.string().default("openai/gpt-oss-120b"),
  EMBEDDING_MODEL: z.string().default("gemini-embedding-2"),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().min(1).default(3072),
  LLM_TEMPERATURE: z.coerce.number().min(0).max(2).default(0.2),
  RETRIEVAL_TOP_K: z.coerce.number().int().min(1).max(50).default(6),
  SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.55),
  RERANK_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  MAX_CONVERSATION_HISTORY: z.coerce.number().int().min(2).max(50).default(10),

  // --- Ingestion & Uploads ---
  CHUNK_SIZE: z.coerce.number().int().min(100).default(800),
  CHUNK_OVERLAP: z.coerce.number().int().min(0).default(120),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).default(20),

  // --- Rate Limiting & Quotas ---
  AUTH_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(30),
  CHAT_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(20),
  GUEST_CHAT_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(10),
  DAILY_USER_QUOTA: z.coerce.number().int().min(1).default(100),
  DAILY_WORKSPACE_QUOTA: z.coerce.number().int().min(1).default(1000),

  // --- CORS & Frontend ---
  CLIENT_URL: z.string().default("http://localhost:5173"),
  ALLOWED_ORIGINS: z.string().default("http://localhost:5173,http://127.0.0.1:5173"),
});

/**
 * Parse a comma-separated list of CORS origins and merge `CLIENT_URL` without duplicates.
 * @param {string} allowedOriginsRaw
 * @param {string} clientUrl
 * @returns {string[]}
 */
export function parseAllowedOrigins(allowedOriginsRaw, clientUrl) {
  const list = allowedOriginsRaw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const trimmedClient = clientUrl?.trim();
  if (trimmedClient && !list.includes(trimmedClient)) {
    list.push(trimmedClient);
  }
  return list;
}

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  allowedOriginsList: parseAllowedOrigins(parsed.data.ALLOWED_ORIGINS, parsed.data.CLIENT_URL),
  isProduction: parsed.data.ENVIRONMENT === "production",
};
