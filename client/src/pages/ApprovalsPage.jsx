import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckSquare, Loader2, X } from "lucide-react";
import { useState } from "react";
import {
  approveActionApi,
  listApprovalsApi,
  rejectActionApi,
} from "../api/approvals.api.js";
import { useWebSocket } from "../hooks/useWebSocket.js";
import { useUiStore } from "../store/uiStore.js";

export default function ApprovalsPage() {
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();
  const [statusFilter, setStatusFilter] = useState("pending");
  const [notes, setNotes] = useState({});

  const { data: approvals = [], isLoading } = useQuery({
    queryKey: ["approvals", statusFilter],
    queryFn: () => listApprovalsApi(statusFilter),
  });

  useWebSocket((msg) => {
    if (msg?.event === "approval_requested" || msg?.event === "approval_decided") {
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
    }
  });

  const approveMutation = useMutation({
    mutationFn: ({ id, note }) => approveActionApi(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      addToast({ type: "success", title: "Action approved and executed" });
    },
    onError: (err) => addToast({ type: "error", title: "Approve failed", message: err.message }),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, note }) => rejectActionApi(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["approvals"] });
      addToast({ type: "info", title: "Action rejected" });
    },
    onError: (err) => addToast({ type: "error", title: "Reject failed", message: err.message }),
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Sensitive Action Approvals</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Review human-in-the-loop requests before sensitive actions execute.
          </p>
        </div>

        <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {["pending", "approved", "rejected"].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                statusFilter === st
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-sm text-slate-500">Loading approvals...</span>
        </div>
      ) : approvals.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <CheckSquare className="h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium">No {statusFilter} approvals</p>
        </div>
      ) : (
        <div className="space-y-4">
          {approvals.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                    {item.action?.name}
                  </span>
                  <h3 className="mt-2 text-base font-semibold">
                    {item.ticket?.title || "Service Request"}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{item.reason}</p>
                </div>
                <span className="text-xs text-slate-400">
                  {new Date(item.created_at).toLocaleString()}
                </span>
              </div>

              {item.action?.arguments && Object.keys(item.action.arguments).length > 0 && (
                <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-200">
                  {JSON.stringify(item.action.arguments, null, 2)}
                </pre>
              )}

              {item.status === "pending" ? (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={notes[item.id] || ""}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                    placeholder="Decision note (optional)..."
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={approveMutation.isPending}
                    onClick={() =>
                      approveMutation.mutate({ id: item.id, note: notes[item.id] || "" })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Check className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    disabled={rejectMutation.isPending}
                    onClick={() =>
                      rejectMutation.mutate({ id: item.id, note: notes[item.id] || "" })
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-500">
                  Decision: <strong className="capitalize">{item.status}</strong>{" "}
                  {item.decision_note ? `— "${item.decision_note}"` : ""}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
