import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Kanban,
  Loader2,
  Plus,
  Table2,
  Ticket as TicketIcon,
  X,
} from "lucide-react";
import { useState } from "react";
import {
  createTicketApi,
  listAssigneesApi,
  listTicketsApi,
  updateTicketApi,
} from "../api/tickets.api.js";
import { useAuthStore } from "../store/authStore.js";
import { useUiStore } from "../store/uiStore.js";

const STATUS_STYLE = {
  open: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  in_progress: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  waiting_approval: "bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300",
  resolved: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  closed: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

const PRIORITY_STYLE = {
  low: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
  medium: "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300",
  high: "bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300",
  urgent: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
};

const KANBAN_COLUMNS = ["open", "in_progress", "waiting_approval", "resolved", "closed"];

export default function TicketsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { addToast } = useUiStore();
  const isStaff = user?.role === "admin" || user?.role === "agent";

  const [viewMode, setViewMode] = useState("table");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCategory, setNewCategory] = useState("general");
  const [newPriority, setNewPriority] = useState("medium");

  const [editStatus, setEditStatus] = useState("");
  const [editPriority, setEditPriority] = useState("");
  const [editAssignee, setEditAssignee] = useState("");
  const [editNote, setEditNote] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["tickets", statusFilter, priorityFilter],
    queryFn: () => listTicketsApi({ status: statusFilter, priority: priorityFilter }),
  });

  const { data: assignees = [] } = useQuery({
    queryKey: ["ticket-assignees"],
    queryFn: listAssigneesApi,
    enabled: isStaff,
  });

  const tickets = data?.items || [];

  const createMutation = useMutation({
    mutationFn: createTicketApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      setShowCreate(false);
      setNewTitle("");
      setNewDesc("");
      addToast({ type: "success", title: "Ticket created" });
    },
    onError: (err) => addToast({ type: "error", title: "Create failed", message: err.message }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) => updateTicketApi(id, payload),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      setSelectedTicket((prev) => (prev ? { ...prev, ...updated } : updated));
      setEditNote("");
      addToast({ type: "success", title: "Ticket updated" });
    },
    onError: (err) => addToast({ type: "error", title: "Update failed", message: err.message }),
  });

  function openTicket(t) {
    setSelectedTicket(t);
    setEditStatus(t.status);
    setEditPriority(t.priority);
    setEditAssignee(t.assigned_to || "");
    setEditNote("");
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">{isStaff ? "Tickets Board" : "My Tickets"}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isStaff
              ? "Manage student queries and service requests across your workspace."
              : "Track your support tickets and status updates."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isStaff && (
            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                  viewMode === "table"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" /> Table
              </button>
              <button
                type="button"
                onClick={() => setViewMode("kanban")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                  viewMode === "kanban"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                <Kanban className="h-3.5 w-3.5" /> Kanban
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> New Ticket
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="all">All Statuses</option>
          {KANBAN_COLUMNS.map((s) => (
            <option key={s} value={s}>
              {s.replace("_", " ")}
            </option>
          ))}
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="all">All Priorities</option>
          <option value="low">low</option>
          <option value="medium">medium</option>
          <option value="high">high</option>
          <option value="urgent">urgent</option>
        </select>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-sm text-slate-500">Loading tickets...</span>
        </div>
      ) : tickets.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <TicketIcon className="h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium">No tickets found</p>
        </div>
      ) : viewMode === "kanban" ? (
        <div className="grid gap-3 md:grid-cols-5">
          {KANBAN_COLUMNS.map((col) => {
            const colTickets = tickets.filter((t) => t.status === col);
            return (
              <div
                key={col}
                className="rounded-xl border border-slate-200 bg-slate-100/70 p-3 dark:border-slate-800 dark:bg-slate-900/70"
              >
                <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase text-slate-600 dark:text-slate-300">
                  <span>{col.replace("_", " ")}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 dark:bg-slate-800">
                    {colTickets.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {colTickets.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => openTicket(t)}
                      className="w-full rounded-lg border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-blue-400 dark:border-slate-800 dark:bg-slate-950"
                    >
                      <p className="line-clamp-2 text-xs font-semibold">{t.title}</p>
                      <div className="mt-2 flex items-center justify-between text-[11px]">
                        <span
                          className={`rounded-full px-2 py-0.5 font-medium ${PRIORITY_STYLE[t.priority]}`}
                        >
                          {t.priority}
                        </span>
                        <span className="capitalize text-slate-500">{t.category}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                {isStaff && <th className="px-4 py-3">Student</th>}
                <th className="px-4 py-3">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {tickets.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => openTicket(t)}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <td className="px-4 py-3 font-medium">{t.title}</td>
                  <td className="px-4 py-3 capitalize text-slate-500">{t.category}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${PRIORITY_STYLE[t.priority]}`}
                    >
                      {t.priority}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[t.status]}`}
                    >
                      {t.status.replace("_", " ")}
                    </span>
                  </td>
                  {isStaff && (
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {t.creator?.name || "Student"}
                    </td>
                  )}
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {new Date(t.updated_at).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Ticket Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate({
                title: newTitle,
                description: newDesc,
                category: newCategory,
                priority: newPriority,
              });
            }}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Create Support Ticket</h3>
              <button type="button" onClick={() => setShowCreate(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div>
              <label className="block text-sm font-medium">Title</label>
              <input
                required
                minLength={3}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-sm font-medium">Description</label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="general">general</option>
                  <option value="fees">fees</option>
                  <option value="exams">exams</option>
                  <option value="hostel">hostel</option>
                  <option value="bus">bus</option>
                  <option value="certificates">certificates</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium">Priority</label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                  <option value="urgent">urgent</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="w-full rounded-lg bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Submit Ticket
            </button>
          </form>
        </div>
      )}

      {/* Ticket Detail & Timeline Modal */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold">{selectedTicket.title}</h3>
                <p className="mt-1 text-xs capitalize text-slate-500">
                  {selectedTicket.category} · {selectedTicket.type.replace("_", " ")}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedTicket(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <p className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950">
              {selectedTicket.description}
            </p>

            {isStaff && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <p className="text-xs font-semibold uppercase text-slate-500">Staff Actions</p>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {KANBAN_COLUMNS.map((s) => (
                      <option key={s} value={s}>
                        {s.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                  <select
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    <option value="urgent">urgent</option>
                  </select>
                  <select
                    value={editAssignee}
                    onChange={(e) => setEditAssignee(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Unassigned</option>
                    {assignees.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="Optional status note..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  disabled={updateMutation.isPending}
                  onClick={() =>
                    updateMutation.mutate({
                      id: selectedTicket.id,
                      payload: {
                        status: editStatus,
                        priority: editPriority,
                        assigned_to: editAssignee || null,
                        ...(editNote.trim() ? { note: editNote.trim() } : {}),
                      },
                    })
                  }
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Save Update
                </button>
              </div>
            )}

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                Status Timeline
              </h4>
              <div className="space-y-2 border-l-2 border-slate-200 pl-3 dark:border-slate-800">
                {(selectedTicket.history || []).map((entry, idx) => (
                  <div key={idx} className="text-xs">
                    <span className="font-semibold capitalize">
                      {String(entry.status).replace("_", " ")}
                    </span>{" "}
                    <span className="text-slate-500">
                      — {entry.note || "Updated"} ({new Date(entry.changed_at).toLocaleString()})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
