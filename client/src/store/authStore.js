/**
 * In-memory authentication store (Zustand).
 *
 * Security rule from spec.md:
 * Access tokens are NEVER saved in localStorage or sessionStorage (which XSS scripts
 * can read). Instead, `accessToken` lives purely in JavaScript memory, and on page
 * reload we silently call `POST /auth/refresh` using the `httpOnly` cookie.
 */

import { create } from "zustand";

export const useAuthStore = create((set) => ({
  accessToken: null,
  user: null,
  workspace: null,
  quota: null,
  isBootstrapping: true,

  setSession: ({ access_token, user, workspace, quota = null }) =>
    set((state) => ({
      accessToken: access_token ?? state.accessToken,
      user: user ?? state.user,
      workspace: workspace ?? state.workspace,
      quota: quota ?? state.quota,
    })),

  setQuota: (quota) => set({ quota }),

  setBootstrapping: (isBootstrapping) => set({ isBootstrapping }),

  clearSession: () =>
    set({
      accessToken: null,
      user: null,
      workspace: null,
      quota: null,
    }),
}));
