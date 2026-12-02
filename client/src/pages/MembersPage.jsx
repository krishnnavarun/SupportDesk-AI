import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2, Users } from "lucide-react";
import {
  listMembersApi,
  removeMemberApi,
  updateMemberRoleApi,
} from "../api/workspace.api.js";
import { useAuthStore } from "../store/authStore.js";
import { useUiStore } from "../store/uiStore.js";

export default function MembersPage() {
  const queryClient = useQueryClient();
  const { workspace, user } = useAuthStore();
  const { addToast } = useUiStore();

  const { data: members = [], isLoading, isError, error } = useQuery({
    queryKey: ["workspace-members"],
    queryFn: listMembersApi,
  });

  const roleMutation = useMutation({
    mutationFn: ({ memberId, role }) => updateMemberRoleApi(memberId, role),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["workspace-members"] });
      addToast({
        type: "success",
        title: "Role updated",
        message: `${updated.name} is now ${updated.role}.`,
      });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Could not update role", message: err.message });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (memberId) => removeMemberApi(memberId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-members"] });
      addToast({ type: "success", title: "Member removed" });
    },
    onError: (err) => {
      addToast({ type: "error", title: "Could not remove member", message: err.message });
    },
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">Workspace Members</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Share join code{" "}
            <code className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs dark:bg-slate-800">
              {workspace?.slug}
            </code>{" "}
            with students so they can join this college.
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          <span className="text-sm text-slate-500">Loading members...</span>
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
          {error.message}
        </div>
      ) : members.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
          <Users className="h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium">No members yet</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {members.map((member) => (
                <tr key={member.id}>
                  <td className="px-4 py-3 font-medium">
                    {member.name}
                    {member.is_owner && (
                      <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-900/50 dark:text-blue-300">
                        Owner
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                    {member.email}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={member.role}
                      disabled={member.is_owner || roleMutation.isPending}
                      onChange={(e) =>
                        roleMutation.mutate({ memberId: member.id, role: e.target.value })
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium capitalize disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="student">student</option>
                      <option value="agent">agent</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={
                        member.is_owner ||
                        member.id === user?.id ||
                        removeMutation.isPending
                      }
                      onClick={() => removeMutation.mutate(member.id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 dark:text-rose-400 dark:hover:bg-rose-950/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
