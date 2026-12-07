import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Hand,
  Inbox as InboxIcon,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { useEffect, useState } from "react";
import { getConversationApi } from "../api/chat.api.js";
import {
  claimConversationApi,
  generateDraftReplyApi,
  listInboxApi,
  releaseConversationApi,
  resolveConversationApi,
  sendAgentReplyApi,
} from "../api/inbox.api.js";
import { listTicketsApi } from "../api/tickets.api.js";
import { useWebSocket } from "../hooks/useWebSocket.js";
import { useUiStore } from "../store/uiStore.js";

const TABS = [
  { id: "waiting_human", label: "Waiting" },
  { id: "mine", label: "Mine" },
  { id: "all", label: "All" },
  { id: "resolved", label: "Resolved" },
];

export default function InboxPage() {
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [tab, setTab] = useState("waiting_human");
  const [selectedConvId, setSelectedConvId] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [draftId, setDraftId] = useState(null);

  const { data: conversations = [], isLoading } = useQuery({
    queryKey: ["inbox", tab],
    queryFn: () => listInboxApi({ status: tab }),
  });

  const { data: detail, isFetching: loadingDetail } = useQuery({
    queryKey: ["conversation", selectedConvId],
    queryFn: () => getConversationApi(selectedConvId),
    enabled: Boolean(selectedConvId),
  });

  const { data: linkedTicketsData } = useQuery({
    queryKey: ["inbox-tickets", selectedConvId],
    queryFn: () => listTicketsApi({ conversation_id: selectedConvId }),
    enabled: Boolean(selectedConvId),
  });

  const { sendFrame } = useWebSocket((msg) => {
    if (msg?.event === "conversation_updated" || msg?.event === "new_message") {
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      if (selectedConvId) {
        queryClient.invalidateQueries({ queryKey: ["conversation", selectedConvId] });
      }
    }
  });

  useEffect(() => {
    if (selectedConvId) {
      sendFrame({ type: "join_conversation", conversationId: selectedConvId });
    }
  }, [selectedConvId, sendFrame]);

  useEffect(() => {
    const existingDraft = detail?.messages?.find((m) => m.is_draft);
    if (existingDraft && !replyText) {
      setReplyText(existingDraft.content);
      setDraftId(existingDraft.id);
    }
  }, [detail, replyText]);

  const claimMutation = useMutation({
    mutationFn: claimConversationApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      queryClient.invalidateQueries({ queryKey: ["conversation", selectedConvId] });
      addToast({ type: "success", title: "Conversation claimed" });
    },
    onError: (err) => addToast({ type: "error", title: "Claim failed", message: err.message }),
  });

  const releaseMutation = useMutation({
    mutationFn: releaseConversationApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      queryClient.invalidateQueries({ queryKey: ["conversation", selectedConvId] });
      addToast({ type: "info", title: "Released back to AI" });
    },
    onError: (err) => addToast({ type: "error", title: "Release failed", message: err.message }),
  });

  const resolveMutation = useMutation({
    mutationFn: resolveConversationApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      queryClient.invalidateQueries({ queryKey: ["conversation", selectedConvId] });
      addToast({ type: "success", title: "Conversation resolved" });
    },
    onError: (err) => addToast({ type: "error", title: "Resolve failed", message: err.message }),
  });

  const draftMutation = useMutation({
    mutationFn: generateDraftReplyApi,
    onSuccess: (draft) => {
      setReplyText(draft.content);
      setDraftId(draft.id);
      addToast({ type: "info", title: "AI draft ready — edit and send" });
    },
    onError: (err) => addToast({ type: "error", title: "Draft failed", message: err.message }),
  });

  const sendMutation = useMutation({
    mutationFn: ({ id, content, draft_id }) => sendAgentReplyApi(id, { content, draft_id }),
    onSuccess: () => {
      setReplyText("");
      setDraftId(null);
      queryClient.invalidateQueries({ queryKey: ["inbox"] });
      queryClient.invalidateQueries({ queryKey: ["conversation", selectedConvId] });
    },
    onError: (err) => addToast({ type: "error", title: "Send failed", message: err.message }),
  });

  const activeConv = detail?.conversation;
  const visibleMessages = (detail?.messages || []).filter((m) => !m.is_draft);
  const linkedTickets = linkedTicketsData?.items || [];

  return (
    <div className="mx-auto grid h-[calc(100vh-7rem)] max-w-7xl grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left Conversation Queue */}
      <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
        <div className="mb-3 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-1.5 overflow-y-auto">
          {isLoading ? (
            <div className="flex justify-center p-6">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            </div>
          ) : conversations.length === 0 ? (
            <div className="flex flex-col items-center p-6 text-center text-xs text-slate-500">
              <InboxIcon className="mb-2 h-6 w-6 opacity-50" />
              No conversations in this queue.
            </div>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setSelectedConvId(c.id);
                  setReplyText("");
                  setDraftId(null);
                }}
                className={`w-full rounded-xl border p-2.5 text-left transition ${
                  selectedConvId === c.id
                    ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/40"
                    : "border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold">
                    {c.student?.name || "Student"}
                  </span>
                  {c.unread_count > 0 && (
                    <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {c.unread_count}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                  {c.title}
                </p>
                <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {c.status.replace("_", " ")}
                </span>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Center Thread & AI Draft Reply */}
      <section className="flex min-h-0 flex-col rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
        {!selectedConvId ? (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
            Select a conversation from the inbox to inspect and reply.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold">{activeConv?.title || "Conversation"}</h3>
                <p className="text-xs capitalize text-slate-500">
                  Status: {activeConv?.status?.replace("_", " ")}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeConv?.status !== "human" && activeConv?.status !== "resolved" && (
                  <button
                    type="button"
                    onClick={() => claimMutation.mutate(selectedConvId)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Hand className="h-3.5 w-3.5" /> Claim
                  </button>
                )}
                {activeConv?.status === "human" && (
                  <button
                    type="button"
                    onClick={() => releaseMutation.mutate(selectedConvId)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium dark:border-slate-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Release to AI
                  </button>
                )}
                {activeConv?.status !== "resolved" && (
                  <button
                    type="button"
                    onClick={() => resolveMutation.mutate(selectedConvId)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Resolve
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {loadingDetail ? (
                <Loader2 className="mx-auto h-5 w-5 animate-spin text-blue-600" />
              ) : (
                visibleMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl p-3 text-sm ${
                      m.sender_type === "system"
                        ? "mx-auto max-w-md bg-slate-100 text-center text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        : m.sender_type === "student"
                          ? "bg-slate-100 dark:bg-slate-800"
                          : "border border-blue-200 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/30"
                    }`}
                  >
                    {m.sender_type !== "system" && (
                      <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">
                        {m.sender_type}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  </div>
                ))
              )}
            </div>

            {/* AI Draft + Reply Box */}
            <div className="space-y-2 border-t border-slate-200 p-3 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  {draftId ? "AI Draft loaded (editable)" : "Staff Reply"}
                </span>
                <button
                  type="button"
                  disabled={draftMutation.isPending}
                  onClick={() => draftMutation.mutate(selectedConvId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-300"
                >
                  {draftMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Generate AI Draft
                </button>
              </div>
              <textarea
                rows={3}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Write a reply or click Generate AI Draft..."
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!replyText.trim() || sendMutation.isPending}
                  onClick={() =>
                    sendMutation.mutate({
                      id: selectedConvId,
                      content: replyText.trim(),
                      draft_id: draftId || undefined,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" /> Send Reply
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Right Linked Tickets Side Panel */}
      <aside className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
        <h3 className="text-sm font-semibold">Linked Tickets</h3>
        {!selectedConvId ? (
          <p className="mt-2 text-xs text-slate-500">Select a conversation to view tickets.</p>
        ) : linkedTickets.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No tickets linked to this conversation yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {linkedTickets.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800"
              >
                <p className="font-semibold">{t.title}</p>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="capitalize">{t.status.replace("_", " ")}</span>
                  <span className="uppercase">{t.priority}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}
