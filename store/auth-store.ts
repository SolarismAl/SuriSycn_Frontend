import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useCtoStore } from "./cto-store";

export interface User {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: "admin" | "manager" | "staff" | "user";
  avatar_url?: string;
  department_id?: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (user: User, token: string) => void;
  updateUser: (partial: Partial<User>) => void;
  logout: () => void;
  setLoading: (loading: boolean) => void;
  hasRole: (...roles: User["role"][]) => boolean;
}

function setSessionCookie(active: boolean) {
  if (typeof document === "undefined") return;
  if (active) {
    document.cookie = "surisync-auth-session=1; Path=/; SameSite=Lax";
  } else {
    document.cookie = "surisync-auth-session=; Path=/; Max-Age=0; SameSite=Lax";
  }
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      login: (user, token) => {
        setSessionCookie(true);
        set({ user, token, isAuthenticated: true });
      },
      updateUser: (partial) =>
        set((state) => ({
          user: state.user ? { ...state.user, ...partial } : null,
        })),
      logout: () => {
        setSessionCookie(false);
        useCtoStore.getState().clearCache();
        set({ user: null, token: null, isAuthenticated: false });
      },
      setLoading: (isLoading) => set({ isLoading }),
      hasRole: (...roles) => {
        const role = get().user?.role;
        return role ? roles.includes(role) : false;
      },
    }),
    {
      name: "surisync-auth",
      partialize: (state) => ({
        user: state.user,
        token: state.token,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);
