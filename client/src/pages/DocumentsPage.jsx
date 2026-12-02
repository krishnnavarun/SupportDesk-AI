import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  deleteDocumentApi,
  listDocumentsApi,
  reindexDocumentApi,
  uploadDocumentsApi,
} from "../api/documents.api.js";
import { useWebSocket } from "../hooks/useWebSocket.js";
import { useUiStore } from "../store/uiStore.js";

const STATUS_BADGES = {
  queued: {
    label: "Queued",
    icon: Clock,
    className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
  processing: {
    label: "Processing",
    icon: Loader2,
    spin: true,
    className: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  },
  ready: {
    label: "Ready",
    icon: CheckCircle2,
    className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  },
  failed: {
    label: "Failed",
    icon: AlertCircle,
    className: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  },
};

export default function DocumentsPage() {
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();
  const fileInputRef = useRef(null);

  const [category, setCategory] = useState("general");
  const [isDragging, setIsDragging] = useState(false);

  const { data: documents = [], isLoading } = useQuery({
    queryKey: ["documents"],
    queryFn: listDocumentsApi,
    // Poll every 3s while any document is still queued/processing (WS updates instantly too).
    refetchInterval: (query) => {
      const list = query.state.data || [];
      return list.some((d) => d.status === "queued" || d.status === "processing") ? 3000 : false;
    },
  });

  useWebSocket((msg) => {
    if (msg?.event !== "document_status" || !msg.data) return;
    queryClient.setQueryData(["documents"], (old = []) => {
      const exists = old.some((d) => d.id === msg.data.id);
      if (!exists) return [msg.data, ...old];
      return old.map((d) => (d.id === msg.data.id ? msg.data : d));
    });
  });

  const uploadMutation = useMutation({
    mutationFn: uploadDocumentsApi,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      addToast({
        type: "success",
        title: "Upload queued",
        message: `${res.documents.length} document(s) queued for chunking & embedding.`,
      });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Upload failed", message: err.message });
    },
  });

  const reindexMutation = useMutation({
    mutationFn: reindexDocumentApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      addToast({ type: "info", title: "Reindex queued" });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Reindex failed", message: err.message });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteDocumentApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
      addToast({ type: "success", title: "Document and chunks deleted" });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Delete failed", message: err.message });
    },
  });

  function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;
    uploadMutation.mutate({ files, category });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">College Knowledge Base</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload official PDFs or TXT circulars. Our BullMQ worker splits and embeds them for RAG.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Category:
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="general">General</option>
            <option value="fees">Fees</option>
            <option value="exams">Exams</option>
            <option value="hostel">Hostel</option>
            <option value="bus">Bus Timings</option>
            <option value="certificates">Certificates</option>
          </select>
        </div>
      </div>

      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition ${
          isDragging
            ? "border-blue-500 bg-blue-50/70 dark:bg-blue-950/30"
            : "border-slate-300 bg-white hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900/50"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.txt"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
        {uploadMutation.isPending ? (
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        ) : (
          <UploadCloud className="h-8 w-8 text-blue-600 dark:text-blue-400" />
        )}
        <p className="mt-3 text-sm font-semibold">
          Drop PDF or TXT files here, or click to browse
        </p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Max 20 MB per file. Duplicate files in the same workspace are rejected automatically.
        </p>
      </div>

      {/* Documents List */}
      {isLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-sm text-slate-500">Loading documents...</span>
        </div>
      ) : documents.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <FileText className="h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium">No documents uploaded yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Upload your college handbook or fee circular above to get started.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Document</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Pages / Chunks</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {documents.map((doc) => {
                const badge = STATUS_BADGES[doc.status] || STATUS_BADGES.queued;
                const Icon = badge.icon;
                return (
                  <tr key={doc.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{doc.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{doc.filename}</p>
                      {doc.error && (
                        <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                          {doc.error}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize text-slate-600 dark:text-slate-300">
                      {doc.category}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
                      >
                        <Icon className={`h-3.5 w-3.5 ${badge.spin ? "animate-spin" : ""}`} />
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {doc.page_count}p / {doc.chunk_count} chunks
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => reindexMutation.mutate(doc.id)}
                          disabled={reindexMutation.isPending}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Reindex
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(doc.id)}
                          disabled={deleteMutation.isPending}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
