import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Bot,
  Clock,
  Headset,
  Loader2,
  MessageSquarePlus,
  Send,
  ThumbsDown,
  ThumbsUp,
  User,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  escalateConversationApi,
  getConversationApi,
  listConversationsApi,
  rateMessageApi,
  streamChatApi,
} from "../api/chat.api.js";
import { useWebSocket } from "../hooks/useWebSocket.js";
import { useAuthStore } from "../store/authStore.js";
import { useUiStore } from "../store/uiStore.js";

export default function ChatPage() {
  const queryClient = useQueryClient();
  const { workspace } = useAuthStore();
  const { addToast } = useUiStore();

  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [activeTool, setActiveTool] = useState(null);
  const [pendingApproval, setPendingApproval] = useState(null);
  const [staffTyping, setStaffTyping] = useState(false);
  const [selectedCitation, setSelectedCitation] = useState(null);
  const bottomRef = useRef(null);

  const { data: conversations = [] } = useQuery({
    queryKey: ["conversations"],
    queryFn: listConversationsApi,
  });

  const { data: convDetail, isFetching: loadingDetail } = useQuery({
    queryKey: ["conversation", activeConvId],
    queryFn: () => getConversationApi(activeConvId),
    enabled: Boolean(activeConvId) && !isStreaming,
  });

  const { sendFrame } = useWebSocket((msg) => {
    if (!msg?.event) return;
    if (msg.event === "new_message" && msg.data?.conversation_id === activeConvId) {
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.data.id)) return prev;
        return [...prev, msg.data];
      });
    } else if (msg.event === "conversation_updated" && msg.data?.id === activeConvId) {
      queryClient.invalidateQueries({ queryKey: ["conversation", activeConvId] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
    } else if (msg.event === "approval_decided") {
      setPendingApproval(null);
      addToast({
        type: msg.data?.status === "approved" ? "success" : "info",
        title: `Request ${msg.data?.status}`,
        message: msg.data?.decision_note || `Action: ${msg.data?.action?.name}`,
      });
      if (activeConvId) {
        queryClient.invalidateQueries({ queryKey: ["conversation", activeConvId] });
      }
    } else if (msg.event === "typing" && msg.data?.conversation_id === activeConvId) {
      setStaffTyping(Boolean(msg.data?.is_typing));
    }
  });

  useEffect(() => {
    if (activeConvId) {
      sendFrame({ type: "join_conversation", conversationId: activeConvId });
    }
  }, [activeConvId, sendFrame]);

  useEffect(() => {
    if (convDetail?.messages && !isStreaming) {
      setMessages(convDetail.messages);
    }
  }, [convDetail, isStreaming]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const rateMutation = useMutation({
    mutationFn: ({ messageId, score }) => rateMessageApi(messageId, { score }),
    onSuccess: (updated) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === updated.id ? { ...m, rating: updated.rating } : m))
      );
      addToast({ type: "success", title: "Thanks for the feedback!" });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Could not save rating", message: err.message });
    },
  });

  const escalateMutation = useMutation({
    mutationFn: (convId) => escalateConversationApi(convId),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["conversation", data.conversation.id] });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      addToast({
        type: "info",
        title: "Connected to staff queue",
        message: "A staff member will reply to this conversation shortly.",
      });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Could not escalate", message: err.message });
    },
  });

  function startNewChat() {
    setActiveConvId(null);
    setMessages([]);
    setSelectedCitation(null);
    setPendingApproval(null);
    setActiveTool(null);
  }

  async function handleSend(e) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;

    const tempUserId = `user-${Date.now()}`;
    const tempAiId = `ai-${Date.now()}`;

    setInput("");
    setSelectedCitation(null);
    setIsStreaming(true);

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, sender_type: "student", content: trimmed, citations: [] },
      {
        id: tempAiId,
        sender_type: "ai",
        content: "",
        citations: [],
        confidence: null,
        streaming: true,
      },
    ]);

    try {
      let resolvedConvId = activeConvId;

      await streamChatApi({
        conversationId: activeConvId,
        message: trimmed,
        onEvent: (event, data) => {
          if (event === "token") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId ? { ...m, content: m.content + (data.text || "") } : m
              )
            );
          } else if (event === "tool_call") {
            setActiveTool(data.status === "running" ? data.name : null);
          } else if (event === "approval_required") {
            setPendingApproval(data);
          } else if (event === "handover") {
            queryClient.invalidateQueries({ queryKey: ["conversations"] });
          } else if (event === "citations") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId ? { ...m, citations: data.citations || [] } : m
              )
            );
          } else if (event === "done") {
            resolvedConvId = data.conversation_id;
            setActiveConvId(data.conversation_id);
            setActiveTool(null);
            setMessages((prev) => {
              if (data.human_active) {
                return prev.filter((m) => m.id !== tempAiId);
              }
              return prev.map((m) =>
                m.id === tempAiId
                  ? {
                      ...m,
                      id: data.message_id || tempAiId,
                      citations: data.citations || m.citations,
                      tool_calls: data.tool_calls || [],
                      confidence: data.confidence ?? null,
                      low_confidence: Boolean(data.low_confidence),
                      streaming: false,
                    }
                  : m
              );
            });
          } else if (event === "error") {
            addToast({ type: "error", title: "Chat error", message: data.error });
          }
        },
      });

      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      if (resolvedConvId) {
        queryClient.invalidateQueries({ queryKey: ["conversation", resolvedConvId] });
      }
    } catch (err) {
      addToast({ type: "error", title: "Failed to send message", message: err.message });
      setMessages((prev) => prev.filter((m) => m.id !== tempAiId));
    } finally {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempAiId && m.streaming ? { ...m, streaming: false } : m))
      );
      setIsStreaming(false);
    }
  }

  const assistantName = workspace?.settings?.assistant_name || "Campus Assistant";
  const welcomeMessage =
    workspace?.settings?.welcome_message ||
    "Hi! Ask me anything about fees, exams, hostel, bus timings, or certificates.";

  return (
    <div className="mx-auto grid h-[calc(100vh-7rem)] max-w-6xl grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Conversation Sidebar */}
      <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
        <button
          type="button"
          onClick={startNewChat}
          className="mb-3 flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          <MessageSquarePlus className="h-4 w-4" />
          New Chat
        </button>

        <div className="flex-1 space-y-1 overflow-y-auto">
          {conversations.length === 0 ? (
            <p className="p-3 text-center text-xs text-slate-500 dark:text-slate-400">
              No conversations yet. Ask your first question!
            </p>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.id}
                type="button"
                onClick={() => {
                  setActiveConvId(conv.id);
                  setSelectedCitation(null);
                }}
                className={`w-full truncate rounded-lg px-3 py-2 text-left text-xs font-medium transition ${
                  activeConvId === conv.id
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {conv.title || "Conversation"}
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Chat Area */}
      <section className="flex min-h-0 flex-col rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-9">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">{assistantName}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Answers strictly from {workspace?.name} documents
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {convDetail?.conversation?.status === "human" ? (
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                Connected to staff
              </span>
            ) : convDetail?.conversation?.status === "waiting_human" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                Waiting for staff
              </span>
            ) : (
              activeConvId && (
                <button
                  type="button"
                  onClick={() => escalateMutation.mutate(activeConvId)}
                  disabled={escalateMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Headset className="h-3.5 w-3.5" />
                  Talk to a human
                </button>
              )
            )}
          </div>
        </div>

        {/* Live Agent Tool / Approval Indicators */}
        {(activeTool || pendingApproval) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            {activeTool && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-2.5 py-0.5 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                <Wrench className="h-3 w-3 animate-pulse" />
                AI is using tool: {activeTool}
              </span>
            )}
            {pendingApproval && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                Waiting for staff approval ({pendingApproval.action})
              </span>
            )}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {loadingDetail && messages.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto mt-10 max-w-md rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center dark:border-slate-800 dark:bg-slate-950/60">
              <Bot className="mx-auto h-8 w-8 text-blue-600 dark:text-blue-400" />
              <p className="mt-3 text-sm font-medium">{welcomeMessage}</p>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.sender_type === "system") {
                return (
                  <div key={msg.id} className="flex justify-center">
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {msg.content}
                    </span>
                  </div>
                );
              }
              const isStudent = msg.sender_type === "student";
              const isAgent = msg.sender_type === "agent";
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isStudent ? "justify-end" : "justify-start"}`}
                >
                  {!isStudent && (
                    <div
                      className={`mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                        isAgent
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                          : "bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400"
                      }`}
                    >
                      {isAgent ? <Headset className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
                    </div>
                  )}

                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-3 text-sm ${
                      isStudent
                        ? "bg-blue-600 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                    }`}
                  >
                    <p className="whitespace-pre-wrap leading-relaxed">
                      {msg.content || (msg.streaming ? "Thinking..." : "")}
                    </p>

                    {/* Tools used by AI */}
                    {msg.tool_calls?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.tool_calls.map((tc, i) => (
                          <span
                            key={`${tc.name}-${i}`}
                            className="inline-flex items-center gap-1 rounded bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          >
                            <Wrench className="h-2.5 w-2.5" />
                            {tc.name}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Clickable Citation Chips */}
                    {msg.citations?.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                        {msg.citations.map((cit, idx) => (
                          <button
                            key={`${cit.document_id}-${cit.page}-${idx}`}
                            type="button"
                            onClick={() => setSelectedCitation({ ...cit, index: idx + 1 })}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-blue-700 shadow-sm ring-1 ring-slate-200 hover:bg-blue-50 dark:bg-slate-900 dark:text-blue-300 dark:ring-slate-700"
                          >
                            <BookOpen className="h-3 w-3" />
                            [{idx + 1}] {cit.title} (p.{cit.page})
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Low confidence hint */}
                    {!isStudent && msg.low_confidence && !msg.streaming && (
                      <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                        Low match confidence — if you still need help, we can raise a support ticket.
                      </p>
                    )}

                    {/* Thumbs up / down rating */}
                    {!isStudent && !msg.streaming && msg.id && !String(msg.id).startsWith("ai-") && (
                      <div className="mt-2 flex items-center gap-2 text-slate-400">
                        <button
                          type="button"
                          onClick={() =>
                            rateMutation.mutate({ messageId: msg.id, score: "up" })
                          }
                          className={`rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-800 ${
                            msg.rating?.score === "up" ? "text-emerald-600 dark:text-emerald-400" : ""
                          }`}
                          aria-label="Helpful"
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            rateMutation.mutate({ messageId: msg.id, score: "down" })
                          }
                          className={`rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-800 ${
                            msg.rating?.score === "down" ? "text-rose-600 dark:text-rose-400" : ""
                          }`}
                          aria-label="Not helpful"
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {isStudent && (
                    <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <User className="h-4 w-4" />
                    </div>
                  )}
                </div>
              );
            })
          )}
          {staffTyping && (
            <p className="text-xs italic text-slate-500 dark:text-slate-400">
              Staff member is typing...
            </p>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Source Preview Drawer */}
        {selectedCitation && (
          <div className="border-t border-slate-200 bg-blue-50/70 px-4 py-3 text-xs dark:border-slate-800 dark:bg-blue-950/30">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-blue-800 dark:text-blue-300">
                  Source [{selectedCitation.index}]: {selectedCitation.title} — Page{" "}
                  {selectedCitation.page}
                </p>
                <p className="mt-1 text-slate-700 dark:text-slate-300">
                  “{selectedCitation.snippet}”
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCitation(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="flex items-center gap-2 border-t border-slate-200 p-3 dark:border-slate-800"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about fees, exams, hostel rules, bus timings..."
            disabled={isStreaming}
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={isStreaming || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isStreaming ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Send
          </button>
        </form>
      </section>
    </div>
  );
}
