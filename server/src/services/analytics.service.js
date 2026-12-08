/**
 * Admin analytics aggregation service (`GET /analytics/summary?range=7d|30d|90d`).
 * Strictly isolated by `workspaceId` from verified JWT.
 */

import { Conversation } from "../models/Conversation.model.js";
import { GuardrailLog } from "../models/GuardrailLog.model.js";
import { Message } from "../models/Message.model.js";
import { Ticket } from "../models/Ticket.model.js";
import { Usage } from "../models/Usage.model.js";

const RANGE_DAYS = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

function normalizeQuestion(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function getAnalyticsSummary({ workspaceId, range = "7d" }) {
  const days = RANGE_DAYS[range] || 7;
  const now = new Date();
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const sinceDateStr = since.toISOString().slice(0, 10);

  const [allConvs, allMsgs, allTickets, allUsage, allGuardrails] = await Promise.all([
    Conversation.find({ workspace_id: workspaceId }),
    Message.find({ workspace_id: workspaceId, is_draft: { $ne: true } }),
    Ticket.find({ workspace_id: workspaceId }),
    Usage.find({ workspace_id: workspaceId }),
    GuardrailLog.find({ workspace_id: workspaceId }),
  ]);

  const convs = allConvs.filter((c) => new Date(c.created_at) >= since);
  const msgs = allMsgs.filter((m) => new Date(m.created_at) >= since);
  const tickets = allTickets.filter((t) => new Date(t.created_at) >= since);
  const usages = allUsage.filter((u) => u.date >= sinceDateStr);
  const guardrails = allGuardrails.filter((g) => new Date(g.created_at) >= since);

  // Group messages by conversation for resolution, handover, and first-response metrics.
  const msgsByConv = new Map();
  for (const m of msgs) {
    const cid = String(m.conversation_id);
    if (!msgsByConv.has(cid)) msgsByConv.set(cid, []);
    msgsByConv.get(cid).push(m);
  }

  let handoverCount = 0;
  let aiResolvedCount = 0;
  const responseTimesMs = [];

  for (const conv of convs) {
    const convMsgs = (msgsByConv.get(String(conv._id)) || []).sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at)
    );
    const hasAgentMsg = convMsgs.some((m) => m.sender_type === "agent");
    const isHandover =
      conv.status === "waiting_human" || conv.status === "human" || hasAgentMsg;

    if (isHandover) {
      handoverCount += 1;
    } else if (convMsgs.some((m) => m.sender_type === "ai")) {
      aiResolvedCount += 1;
    }

    const firstStudent = convMsgs.find((m) => m.sender_type === "student");
    const firstReply = convMsgs.find(
      (m) =>
        (m.sender_type === "ai" || m.sender_type === "agent") &&
        firstStudent &&
        new Date(m.created_at) >= new Date(firstStudent.created_at)
    );
    if (firstStudent && firstReply) {
      responseTimesMs.push(new Date(firstReply.created_at) - new Date(firstStudent.created_at));
    }
  }

  const totalConversations = convs.length;
  const aiResolutionRate =
    totalConversations > 0 ? Number(((aiResolvedCount / totalConversations) * 100).toFixed(1)) : 0;
  const handoverRate =
    totalConversations > 0 ? Number(((handoverCount / totalConversations) * 100).toFixed(1)) : 0;
  const avgFirstResponseMs =
    responseTimesMs.length > 0
      ? Math.round(responseTimesMs.reduce((a, b) => a + b, 0) / responseTimesMs.length)
      : 0;

  // Tickets by status & category.
  const ticketsByStatus = {
    open: 0,
    in_progress: 0,
    waiting_approval: 0,
    resolved: 0,
    closed: 0,
  };
  const ticketsByCategory = {};
  for (const t of tickets) {
    ticketsByStatus[t.status] = (ticketsByStatus[t.status] || 0) + 1;
    ticketsByCategory[t.category] = (ticketsByCategory[t.category] || 0) + 1;
  }

  // Top 10 questions & Unanswered topics (low confidence or "don't know" answers).
  const questionGroups = new Map();
  const unansweredGroups = new Map();

  for (const conv of convs) {
    const convMsgs = (msgsByConv.get(String(conv._id)) || []).sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at)
    );

    for (let i = 0; i < convMsgs.length; i += 1) {
      const m = convMsgs[i];
      if (m.sender_type !== "student") continue;
      const norm = normalizeQuestion(m.content);
      if (!norm) continue;

      const existing = questionGroups.get(norm) || { question: m.content, count: 0 };
      existing.count += 1;
      questionGroups.set(norm, existing);

      const nextAi = convMsgs.slice(i + 1).find((x) => x.sender_type === "ai");
      const isDontKnow =
        nextAi &&
        ((typeof nextAi.confidence === "number" && nextAi.confidence < 0.5) ||
          /don't know|do not know|couldn't find|no relevant|not covered/i.test(nextAi.content));

      if (isDontKnow) {
        const u = unansweredGroups.get(norm) || {
          question: m.content,
          count: 0,
          avg_confidence: nextAi.confidence ?? 0,
        };
        u.count += 1;
        unansweredGroups.set(norm, u);
      }
    }
  }

  const topQuestions = [...questionGroups.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const unansweredTopics = [...unansweredGroups.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  // Thumbs-up ratio.
  let thumbsUp = 0;
  let totalRatings = 0;
  for (const m of msgs) {
    if (m.rating?.score === "up") {
      thumbsUp += 1;
      totalRatings += 1;
    } else if (m.rating?.score === "down") {
      totalRatings += 1;
    }
  }
  const thumbsUpRatio =
    totalRatings > 0 ? Number(((thumbsUp / totalRatings) * 100).toFixed(1)) : 0;

  // Daily message volume across the selected range.
  const volumeByDay = new Map();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    volumeByDay.set(d, 0);
  }
  for (const m of msgs) {
    const d = new Date(m.created_at).toISOString().slice(0, 10);
    if (volumeByDay.has(d)) {
      volumeByDay.set(d, volumeByDay.get(d) + 1);
    }
  }
  const dailyMessageVolume = [...volumeByDay.entries()].map(([date, count]) => ({ date, count }));

  const estimatedTokenUsage = usages.reduce(
    (sum, u) => sum + Number(u.token_estimate || 0),
    0
  );

  const guardrailTriggers = {};
  for (const g of guardrails) {
    guardrailTriggers[g.trigger_type] = (guardrailTriggers[g.trigger_type] || 0) + 1;
  }

  return {
    range: `${days}d`,
    total_conversations: totalConversations,
    ai_resolution_rate: aiResolutionRate,
    handover_rate: handoverRate,
    avg_first_response_ms: avgFirstResponseMs,
    tickets_by_status: ticketsByStatus,
    tickets_by_category: ticketsByCategory,
    top_questions: topQuestions,
    unanswered_topics: unansweredTopics,
    thumbs_up_ratio: thumbsUpRatio,
    total_ratings: totalRatings,
    daily_message_volume: dailyMessageVolume,
    estimated_token_usage: estimatedTokenUsage,
    guardrail_triggers: guardrailTriggers,
  };
}
