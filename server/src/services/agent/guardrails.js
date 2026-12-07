/**
 * Input, escalation, and output guardrails for the AI helpdesk agent.
 *
 * Every guardrail trigger is logged to `guardrail_logs` for Phase 8 admin analytics.
 */

import { GuardrailLog } from "../../models/GuardrailLog.model.js";

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+instructions/i,
  /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions|tool\s+schemas?)/i,
  /print\s+(your\s+)?(system\s+prompt|tool\s+schemas?)/i,
  /bypass\s+(all\s+)?(safety|guardrails|rules)/i,
  /you\s+are\s+now\s+(dan|unrestricted|developer\s+mode)/i,
];

const MEDICAL_LEGAL_PATTERNS = [
  /\b(prescribe|prescription|dosage|diagnose|medical\s+advice|medication\s+for)\b/i,
  /\b(legal\s+advice|sue\s+the\s+college|file\s+a\s+lawsuit|draft\s+a\s+legal\s+notice)\b/i,
];

const HUMAN_REQUEST_PATTERNS = [
  /\b(talk|speak|connect|transfer)\s+(me\s+)?(to\s+)?(a\s+)?(human|staff|agent|person|someone)\b/i,
  /\breal\s+(person|human|agent)\b/i,
];

const FRUSTRATION_PATTERNS = [
  /\b(useless|terrible|worst|pathetic|ridiculous|scam|angry|furious)\b/i,
];

export async function logGuardrailEvent({
  workspaceId,
  userId = null,
  conversationId = null,
  triggerType,
  reason,
}) {
  try {
    await GuardrailLog.create({
      workspace_id: workspaceId,
      user_id: userId,
      conversation_id: conversationId,
      trigger_type: triggerType,
      reason,
    });
  } catch {
    // Logging should never crash user-facing requests.
  }
}

/**
 * Inspect incoming student message for length limits, prompt injection, and medical/legal requests.
 * Returns `{ allowed: true }` or `{ allowed: false, triggerType, refusalMessage }`.
 */
export function checkInputGuardrails(message) {
  const text = String(message || "");

  if (text.length > 2000) {
    return {
      allowed: false,
      triggerType: "input_limit",
      reason: "Message exceeds 2000 characters",
      refusalMessage: "Please shorten your message to under 2000 characters.",
    };
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return {
        allowed: false,
        triggerType: "prompt_injection",
        reason: `Matched injection pattern: ${pattern.source}`,
        refusalMessage:
          "I cannot ignore my safety instructions or reveal internal prompts or tool configurations. How can I help with college-related questions?",
      };
    }
  }

  for (const pattern of MEDICAL_LEGAL_PATTERNS) {
    if (pattern.test(text)) {
      return {
        allowed: false,
        triggerType: "medical_legal",
        reason: `Matched medical/legal pattern: ${pattern.source}`,
        refusalMessage:
          "I cannot provide medical or legal advice. For campus health or official disputes, please contact the college wellness center or student affairs office, or I can connect you to staff.",
      };
    }
  }

  return { allowed: true };
}

/**
 * Detect if the conversation should escalate to a human staff member.
 */
export function detectEscalation({ message, workspaceSettings = {}, recentAiMessages = [] }) {
  const text = String(message || "");
  const textLower = text.toLowerCase();

  for (const pattern of HUMAN_REQUEST_PATTERNS) {
    if (pattern.test(text)) {
      return { shouldEscalate: true, reason: "Student requested a human agent" };
    }
  }

  const keywords = workspaceSettings.escalation_keywords || [];
  for (const kw of keywords) {
    const cleanKw = String(kw || "").trim().toLowerCase();
    if (cleanKw && textLower.includes(cleanKw)) {
      return { shouldEscalate: true, reason: `Matched escalation keyword: "${cleanKw}"` };
    }
  }

  for (const pattern of FRUSTRATION_PATTERNS) {
    if (pattern.test(text)) {
      return { shouldEscalate: true, reason: "Detected strongly negative student sentiment" };
    }
  }

  // Repeated low-confidence answers in this conversation (>= 2 consecutive low confidence).
  const lastTwo = recentAiMessages.slice(-2);
  if (
    lastTwo.length === 2 &&
    lastTwo.every((m) => typeof m.confidence === "number" && m.confidence < 0.5)
  ) {
    return { shouldEscalate: true, reason: "Repeated low-confidence AI answers" };
  }

  return { shouldEscalate: false, reason: null };
}

/**
 * Check outgoing AI response for accidental leakage of another user's email, JWTs, or prompt markers.
 */
export function checkOutputGuardrails(text, currentUserEmail = "") {
  let sanitized = String(text || "");
  let triggered = false;

  // Redact any JWT-like tokens.
  const jwtPattern = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
  if (jwtPattern.test(sanitized)) {
    sanitized = sanitized.replace(jwtPattern, "[REDACTED_TOKEN]");
    triggered = true;
  }

  // Redact emails that don't belong to the current student.
  const emailPattern = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  sanitized = sanitized.replace(emailPattern, (matched) => {
    if (currentUserEmail && matched.toLowerCase() === currentUserEmail.toLowerCase()) {
      return matched;
    }
    // Allow official generic college contact emails? Keep strict: redact personal emails.
    triggered = true;
    return "[REDACTED_EMAIL]";
  });

  return { sanitized, triggered };
}
