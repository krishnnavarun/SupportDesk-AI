import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, Loader2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { getMyWorkspaceApi, updateMyWorkspaceApi } from "../api/workspace.api.js";
import { useAuthStore } from "../store/authStore.js";
import { useUiStore } from "../store/uiStore.js";

function splitCommaList(value) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function SettingsPage() {
  const { setSession } = useAuthStore();
  const { addToast } = useUiStore();

  const { data: workspace, isLoading } = useQuery({
    queryKey: ["my-workspace"],
    queryFn: getMyWorkspaceApi,
  });

  const [name, setName] = useState("");
  const [assistantName, setAssistantName] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [brandColor, setBrandColor] = useState("#2563eb");
  const [escalationKeywords, setEscalationKeywords] = useState("");
  const [sensitiveActions, setSensitiveActions] = useState("");
  const [allowedOrigins, setAllowedOrigins] = useState("");

  useEffect(() => {
    if (!workspace) return;
    setName(workspace.name || "");
    setAssistantName(workspace.settings?.assistant_name || "");
    setWelcomeMessage(workspace.settings?.welcome_message || "");
    setBrandColor(workspace.settings?.brand_color || "#2563eb");
    setEscalationKeywords((workspace.settings?.escalation_keywords || []).join(", "));
    setSensitiveActions((workspace.settings?.sensitive_actions || []).join(", "));
    setAllowedOrigins((workspace.settings?.allowed_origins || []).join(", "));
  }, [workspace]);

  const saveMutation = useMutation({
    mutationFn: updateMyWorkspaceApi,
    onSuccess: (updated) => {
      setSession({ workspace: updated });
      addToast({ type: "success", title: "Workspace settings saved" });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Failed to save settings", message: err.message });
    },
  });

  function handleSubmit(e) {
    e.preventDefault();
    saveMutation.mutate({
      name,
      settings: {
        assistant_name: assistantName,
        welcome_message: welcomeMessage,
        brand_color: brandColor,
        escalation_keywords: splitCommaList(escalationKeywords),
        sensitive_actions: splitCommaList(sensitiveActions),
        allowed_origins: splitCommaList(allowedOrigins),
      },
    });
  }

  const widgetSnippet = workspace
    ? `<script src="${window.location.origin}/widget.js" data-public-key="${workspace.public_key}" async></script>`
    : "";

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading workspace settings...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Workspace Settings</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Customize your AI assistant, escalation rules, sensitive actions, and widget embed snippet.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium">College Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Assistant Name</label>
            <input
              type="text"
              required
              value={assistantName}
              onChange={(e) => setAssistantName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium">Welcome Message</label>
          <textarea
            rows={2}
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-sm font-medium">Brand Color</label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="color"
                value={brandColor}
                onChange={(e) => setBrandColor(e.target.value)}
                className="h-9 w-12 cursor-pointer rounded border border-slate-300 bg-transparent dark:border-slate-700"
              />
              <input
                type="text"
                value={brandColor}
                onChange={(e) => setBrandColor(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium">
              Allowed Embed Origins (comma-separated)
            </label>
            <input
              type="text"
              value={allowedOrigins}
              onChange={(e) => setAllowedOrigins(e.target.value)}
              placeholder="https://college.edu, http://127.0.0.1:5500"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium">
            Escalation Keywords (comma-separated)
          </label>
          <input
            type="text"
            value={escalationKeywords}
            onChange={(e) => setEscalationKeywords(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </div>

        <div>
          <label className="block text-sm font-medium">
            Sensitive Actions Requiring Staff Approval (comma-separated)
          </label>
          <input
            type="text"
            value={sensitiveActions}
            onChange={(e) => setSensitiveActions(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </div>

        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Save Settings
        </button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Embeddable Widget Snippet</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Widget bundle will be served in Phase 8 using this workspace public key.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(widgetSnippet);
              addToast({ type: "success", title: "Embed snippet copied" });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" />
            Copy
          </button>
        </div>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs text-emerald-400">
          {widgetSnippet}
        </pre>
      </div>
    </div>
  );
}
