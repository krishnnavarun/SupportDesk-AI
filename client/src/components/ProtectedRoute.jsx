import { Loader2, ShieldAlert } from "lucide-react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../store/authStore.js";

/**
 * Protects private routes and optionally restricts by user role (`admin`, `agent`, `student`).
 */
export default function ProtectedRoute({ allowedRoles }) {
  const { user, isBootstrapping } = useAuthStore();
  const location = useLocation();

  if (isBootstrapping) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-slate-950">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Restoring your session...
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <ShieldAlert className="h-12 w-12 text-amber-500" />
        <h2 className="text-xl font-semibold">Access Restricted</h2>
        <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
          Your role (<span className="font-medium">{user.role}</span>) does not have
          permission to view this page.
        </p>
        <Link
          to="/chat"
          className="mt-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Back to Chat
        </Link>
      </div>
    );
  }

  return <Outlet />;
}
