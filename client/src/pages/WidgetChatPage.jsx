import { BookOpen, Bot, Loader2, Send, Ticket, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { API_BASE_URL } from "../api/client.js";

export default function WidgetChatPage() {
  const [searchParams] = useSearchParams();
  const publicKey = searchParams.get("public_key") || "";
  const apiBase = searchParams.get("api") || API_BASE_URL;

  const [config, setConfig] = useState(null);
  const [configError, setConfigError] = useState("");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedCit, setSelectedCit] = useState(null);

  const [showTicketForm, setShowTicketForm] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [ticketTitle, setTicketTitle] = useState("");
  const [ticketDesc, setTicketDesc] = useState("");
  const [ticketMsg, setTicketMsg] = useState("");

  const bottomRef = useRef(null);

  useEffect(() => {
    if (!publicKey) {
      setConfigError("Missing widget public key.");
      return;
    }
    fetch(`${apiBase}/widget/config?public_key=${encodeURIComponent(publicKey)}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Widget unavailable");
        setConfig(body);
      })
      .catch((err) => setConfigError(err.message));
  }, [publicKey, apiBase]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function handleSend(e) {
    e.preventDefault();
    const text = input.trim();
    if (!text || isStreaming) return;

    const userMsg = { id: `u-${Date.now()}`, role: "user", content: text, citations: [] };
    const aiId = `a-${Date.now()}`;
    const historyPayload = messages
      .filter((m) => m.content)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setInput("");
    setIsStreaming(true);
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: aiId, role: "assistant", content: "", citations: [], streaming: true },
    ]);

    try {
      const res = await fetch(`${apiBase}/widget/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          public_key: publicKey,
          message: text,
          history: historyPayload,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Rate limit or connection error");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() || "";

        for (const block of blocks) {
          if (!block.trim()) continue;
          let ev = "message";
          let dataStr = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) ev = line.slice(6).trim();
            else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          const data = JSON.parse(dataStr);
          if (ev === "token") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiId ? { ...m, content: m.content + (data.text || "") } : m
              )
            );
          } else if (ev === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiId
                  ? { ...m, citations: data.citations || [], streaming: false }
                  : m
              )
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === aiId ? { ...m, content: err.message, streaming: false } : m
        )
      );
    } finally {
      setIsStreaming(false);
    }
  }

  async function submitGuestTicket(e) {
    e.preventDefault();
    setTicketMsg("");
    try {
      const res = await fetch(`${apiBase}/widget/ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          public_key: publicKey,
          guest_name: guestName,
          guest_email: guestEmail,
          title: ticketTitle,
          description: ticketDesc,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Could not create ticket");
      setTicketMsg(`Ticket created (#${body.id.slice(-6)}). Staff will reply to ${guestEmail}.`);
      setTicketTitle("");
      setTicketDesc("");
    } catch (err) {
      setTicketMsg(err.message);
    }
  }

  if (configError) {
    return (
      <div className="flex h-screen items-center justify-center p-4 text-center text-sm text-rose-600">
        {configError}
      </div>
    );
  }

  const brandColor = config?.brand_color || "#2563eb";

  return (
    <div className="flex h-screen flex-col bg-white text-slate-900">
      <header
        style={{ backgroundColor: brandColor }}
        className="flex items-center justify-between px-4 py-3 text-white"
      >
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5" />
          <div>
            <p className="text-sm font-semibold">{config?.assistant_name || "Assistant"}</p>
            <p className="text-[11px] opacity-85">{config?.workspace_name || "College Helpdesk"}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowTicketForm((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-white/20 px-2.5 py-1 text-xs font-medium hover:bg-white/30"
        >
          <Ticket className="h-3.5 w-3.5" />
          {showTicketForm ? "Back to Chat" : "Raise Ticket"}
        </button>
      </header>

      {showTicketForm ? (
        <form onSubmit={submitGuestTicket} className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
          <p className="text-xs text-slate-500">
            Provide your name and email so college staff can follow up on your request.
          </p>
          <input
            required
            minLength={2}
            placeholder="Your Name"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="email"
            placeholder="Your Email"
            value={guestEmail}
            onChange={(e) => setGuestEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            minLength={3}
            placeholder="Subject"
            value={ticketTitle}
            onChange={(e) => setTicketTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <textarea
            required
            minLength={5}
            rows={3}
            placeholder="Describe your question..."
            value={ticketDesc}
            onChange={(e) => setTicketDesc(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            style={{ backgroundColor: brandColor }}
            className="w-full rounded-lg py-2 text-sm font-semibold text-white"
          >
            Submit Ticket
          </button>
          {ticketMsg && <p className="text-xs font-medium text-blue-700">{ticketMsg}</p>}
        </form>
      ) : (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
            {messages.length === 0 ? (
              <div className="rounded-xl bg-slate-100 p-3 text-xs text-slate-700">
                {config?.welcome_message || "Ask a question about this college!"}
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    style={m.role === "user" ? { backgroundColor: brandColor } : undefined}
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                      m.role === "user"
                        ? "text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-900"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{m.content || (m.streaming ? "Thinking..." : "")}</p>
                    {m.citations?.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {m.citations.map((cit, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setSelectedCit(cit)}
                            className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-blue-700 ring-1 ring-slate-200"
                          >
                            <BookOpen className="h-2.5 w-2.5" />[{i + 1}] p.{cit.page}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={bottomRef} />
          </div>

          {selectedCit && (
            <div className="border-t border-slate-200 bg-slate-50 p-2.5 text-[11px]">
              <div className="flex items-start justify-between gap-2">
                <p>
                  <strong>{selectedCit.title}</strong> (p.{selectedCit.page}): “{selectedCit.snippet}”
                </p>
                <button type="button" onClick={() => setSelectedCit(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSend} className="flex gap-2 border-t border-slate-200 p-2.5">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask a question..."
              disabled={isStreaming}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs outline-none"
            />
            <button
              type="submit"
              disabled={isStreaming || !input.trim()}
              style={{ backgroundColor: brandColor }}
              className="rounded-lg px-3 py-1.5 text-white disabled:opacity-50"
            >
              {isStreaming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
