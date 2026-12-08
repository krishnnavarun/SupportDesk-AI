import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, Clock, Loader2, MessageSquare, ThumbsUp, Zap } from "lucide-react";
import { useState } from "react";
import { getAnalyticsSummaryApi } from "../api/analytics.api.js";

export default function AnalyticsPage() {
  const [range, setRange] = useState("7d");

  const { data, isLoading } = useQuery({
    queryKey: ["analytics-summary", range],
    queryFn: () => getAnalyticsSummaryApi(range),
  });

  if (isLoading || !data) {
    return (
      <div className="flex items-center gap-2 p-8 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" /> Loading analytics...
      </div>
    );
  }

  const maxDaily = Math.max(1, ...(data.daily_message_volume || []).map((d) => d.count));
  const categories = Object.entries(data.tickets_by_category || {});

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Helpdesk Analytics</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track AI resolution performance, ticket categories, and missing knowledge-base topics.
          </p>
        </div>

        <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {["7d", "30d", "90d"].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                range === r
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard icon={MessageSquare} label="Conversations" value={data.total_conversations} />
        <KpiCard icon={BarChart3} label="AI Resolution" value={`${data.ai_resolution_rate}%`} />
        <KpiCard icon={Clock} label="Handover Rate" value={`${data.handover_rate}%`} />
        <KpiCard
          icon={ThumbsUp}
          label="Thumbs-Up"
          value={`${data.thumbs_up_ratio}%`}
          sub={`${data.total_ratings} rated`}
        />
        <KpiCard
          icon={Zap}
          label="Est. Tokens"
          value={data.estimated_token_usage.toLocaleString()}
          sub={`Avg first reply: ${data.avg_first_response_ms}ms`}
        />
      </div>

      {/* Charts Row */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Daily Volume Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold">Daily Message Volume</h3>
          <div className="mt-4 flex h-40 items-end gap-1.5">
            {(data.daily_message_volume || []).slice(-14).map((d) => {
              const pct = Math.max(4, Math.round((d.count / maxDaily) * 100));
              return (
                <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] text-slate-500">{d.count}</span>
                  <div
                    style={{ height: `${pct}%` }}
                    className="w-full rounded-t bg-blue-600/85 dark:bg-blue-500"
                    title={`${d.date}: ${d.count} messages`}
                  />
                  <span className="text-[9px] text-slate-400">{d.date.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tickets Breakdown */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold">Tickets by Status & Category</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(data.tickets_by_status || {}).map(([st, count]) => (
              <span
                key={st}
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium capitalize dark:bg-slate-800"
              >
                {st.replace("_", " ")}: <strong>{count}</strong>
              </span>
            ))}
          </div>

          <div className="mt-4 space-y-2">
            {categories.length === 0 ? (
              <p className="text-xs text-slate-500">No tickets in this range yet.</p>
            ) : (
              categories.map(([cat, count]) => (
                <div key={cat} className="flex items-center gap-3 text-xs">
                  <span className="w-24 capitalize text-slate-600 dark:text-slate-300">{cat}</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      style={{ width: `${Math.min(100, count * 20)}%` }}
                      className="h-full rounded-full bg-emerald-500"
                    />
                  </div>
                  <span className="w-6 text-right font-semibold">{count}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Top Questions & Unanswered Topics */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-sm font-semibold">Top Student Questions</h3>
          {data.top_questions.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No questions recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-200 text-xs dark:divide-slate-800">
              {data.top_questions.map((q, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2">
                  <span className="truncate">{q.question}</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold dark:bg-slate-800">
                    {q.count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 dark:border-amber-900/60 dark:bg-amber-950/20">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-semibold">Unanswered Topics (Missing Docs)</h3>
          </div>
          {data.unanswered_topics.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              No unanswered low-confidence topics in this period.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-amber-200/70 text-xs dark:divide-amber-900/40">
              {data.unanswered_topics.map((u, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2">
                  <span className="truncate">{u.question}</span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
                    {u.count}x
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiCard(props) {
  const { icon: Icon, label, value, sub } = props;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
        <span className="text-xs font-medium">{label}</span>
        <Icon className="h-4 w-4" />
      </div>
      <p className="mt-2 text-2xl font-bold">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-slate-500">{sub}</p>}
    </div>
  );
}
