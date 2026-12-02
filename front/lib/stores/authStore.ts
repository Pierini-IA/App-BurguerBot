import { create } from "zustand";
import { persist } from "zustand/middleware";
import { Usuario, LoginCredentials, Rol } from "@/types/usuario";
import { authApi } from "@/lib/api/auth";
import { defaults } from "@/lib/config/defaults";
import type { ErrorLike } from "@/lib/api/axios";
import { clearSessionCookie, setSessionCookie } from "@/lib/auth/session-cookie";

/**
 * Estado de autenticación
 */
interface AuthState {
  // State
  user: Usuario | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  // Actions
  login: (credentials: LoginCredentials) => Promise<void>;
  logout: () => void;
  setUser: (user: Usuario) => void;
  clearError: () => void;
  loadUser: () => Promise<void>;
  checkAuth: () => Promise<boolean>;
}

/**
 * Store de autenticación con Zustand
 * Persiste token y usuario en localStorage, y copia el JWT a la cookie de sesión
 * que lee `middleware.ts` (ver `lib/auth/session-cookie.ts`).
 */
export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      // Initial state
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,

      // Login
      login: async (credentials: LoginCredentials) => {
        set({ isLoading: true, error: null });
        try {
          const response = await authApi.login(credentials);

          // Guardar token en localStorage
          localStorage.setItem(defaults.storage.token, response.token);
          // Y en una cookie, para que el proxy de Next pueda rutear por rol en el servidor
          setSessionCookie(response.token);

          // Convertir la respuesta del backend a Usuario
          const user: Usuario = {
            username: response.username,
            rol: response.rol as Rol,
            telefonoLocal: response.telefonoLocal,
          };

          set({
            user,
            token: response.token,
            isAuthenticated: true,
            isLoading: false,
          });
        } catch (caught) {
          const error = caught as ErrorLike;
          const errorMessage = error.response?.data?.message || error.message || "Error al iniciar sesión";

          set({
            error: errorMessage,
            isLoading: false,
            isAuthenticated: false,
          });

          throw new Error(errorMessage);
        }
      },

      // Logout
      logout: () => {
        authApi.logout();
        set({
          user: null,
          token: null,
          isAuthenticated: false,
          error: null,
        });
      },

      // Actualizar usuario
      setUser: (user: Usuario) => {
        set({ user });
      },

      // Limpiar error
      clearError: () => {
        set({ error: null });
      },

      // Cargar usuario desde el store persistido (Zustand ya maneja la persistencia)
      loadUser: async () => {
        const token = localStorage.getItem(defaults.storage.token);
        const state = get();

        if (!token || !state.user) {
          clearSessionCookie();
          set({ isAuthenticated: false, isLoading: false });
          return;
        }

        // El usuario ya está cargado desde Zustand persist
        set({ isAuthenticated: true, isLoading: false });
      },

      // Verificar si el usuario está autenticado
      checkAuth: async (): Promise<boolean> => {
        const token = localStorage.getItem(defaults.storage.token);
        const state = get();
        return !!(token && state.user && state.isAuthenticated);
      },
    }),
    {
      name: "auth-storage",
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
      // Mantiene la cookie del proxy alineada con localStorage al cargar la app:
      // sesiones iniciadas antes de que existiera la cookie la recuperan, y una
      // sesión borrada no deja una cookie huérfana.
      onRehydrateStorage: () => (state) => {
        if (typeof window === "undefined") return;
        const token = localStorage.getItem(defaults.storage.token);
        if (token && state?.user && state.isAuthenticated) setSessionCookie(token);
        else clearSessionCookie();
      },
    }
  )
);
