import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { getMeApi } from "./api/auth.api.js";
import { refreshAccessToken } from "./api/client.js";
import AppLayout from "./components/AppLayout.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import ToastContainer from "./components/ToastContainer.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import MembersPage from "./pages/MembersPage.jsx";
import PlaceholderPage from "./pages/PlaceholderPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";
import { useAuthStore } from "./store/authStore.js";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Shared promise prevents React StrictMode's double-mount from firing two
// `/auth/refresh` calls against single-use refresh token rotation.
let bootstrapPromise = null;

function bootstrapSession() {
  if (bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    const { setBootstrapping, setQuota } = useAuthStore.getState();
    try {
      const token = await refreshAccessToken();
      if (token) {
        const me = await getMeApi();
        setQuota(me.quota);
      }
    } catch {
      // Unauthenticated visitor — `ProtectedRoute` will redirect to `/login`.
    } finally {
      setBootstrapping(false);
    }
  })();

  return bootstrapPromise;
}

export default function App() {
  useEffect(() => {
    bootstrapSession();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          {/* Public auth routes */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          {/* Authenticated routes */}
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<Navigate to="/chat" replace />} />
              <Route
                path="/chat"
                element={
                  <PlaceholderPage
                    title="Student AI Assistant Chat"
                    phase="Phases 5 & 6"
                    description="Streamed answers with source citations, tool calls, and human handover will live here."
                  />
                }
              />
              <Route
                path="/tickets"
                element={
                  <PlaceholderPage
                    title="Tickets"
                    phase="Phase 7"
                    description="Track your service requests, priorities, and ticket status timeline here."
                  />
                }
              />

              {/* Agent + Admin routes */}
              <Route element={<ProtectedRoute allowedRoles={["agent", "admin"]} />}>
                <Route
                  path="/inbox"
                  element={
                    <PlaceholderPage
                      title="Live Agent Inbox"
                      phase="Phase 7"
                      description="Claim student conversations, review AI-drafted replies, and chat live over WebSockets."
                    />
                  }
                />
                <Route
                  path="/approvals"
                  element={
                    <PlaceholderPage
                      title="Pending Approvals"
                      phase="Phase 7"
                      description="Approve or reject sensitive AI actions (fee refunds, certificates, hostel changes)."
                    />
                  }
                />
              </Route>

              {/* Admin-only routes */}
              <Route element={<ProtectedRoute allowedRoles={["admin"]} />}>
                <Route
                  path="/documents"
                  element={
                    <PlaceholderPage
                      title="College Documents"
                      phase="Phase 4"
                      description="Upload PDFs/TXT circulars and watch background chunking & Gemini embedding progress live."
                    />
                  }
                />
                <Route path="/members" element={<MembersPage />} />
                <Route
                  path="/analytics"
                  element={
                    <PlaceholderPage
                      title="Helpdesk Analytics"
                      phase="Phase 8"
                      description="View AI resolution rate, handover rate, top questions, and unanswered topics."
                    />
                  }
                />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/chat" replace />} />
        </Routes>
      </BrowserRouter>
      <ToastContainer />
    </QueryClientProvider>
  );
}
