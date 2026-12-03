import { create } from "zustand";
import { persist } from "zustand/middleware";
import { Usuario, LoginCredentials, LoginResponse, Rol } from "@/types/usuario";
import { authApi } from "@/lib/api/auth";
import { defaults } from "@/lib/config/defaults";
import type { ErrorLike } from "@/lib/api/axios";
import { clearSessionCookie, setSessionCookie } from "@/lib/auth/session-cookie";
import { guardarLocalDispositivo } from "@/lib/auth/dispositivo";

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
  /** Ingreso con PIN en el dispositivo vinculado al local (ADR-023). */
  loginConPin: (telefonoLocal: string, pin: string, dispositivo?: string | null) => Promise<void>;
  logout: () => void;
  setUser: (user: Usuario) => void;
  clearError: () => void;
  loadUser: () => Promise<void>;
  checkAuth: () => Promise<boolean>;
}

/**
 * Guarda el token (localStorage y la cookie que lee el proxy de Next para rutear por rol en el
 * servidor) y arma el estado de sesión a partir de la respuesta del login.
 */
function iniciarSesion(response: LoginResponse): Pick<AuthState, "user" | "token" | "isAuthenticated" | "isLoading"> {
  localStorage.setItem(defaults.storage.token, response.token);
  setSessionCookie(response.token);
  const user: Usuario = {
    username: response.username,
    rol: response.rol as Rol,
    telefonoLocal: response.telefonoLocal,
  };
  return { user, token: response.token, isAuthenticated: true, isLoading: false };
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
          set(iniciarSesion(response));
          // Cualquier ingreso de alguien del local vincula el dispositivo para el PIN (ADR-023).
          guardarLocalDispositivo(response.telefonoLocal, response.nombreLocal, response.dispositivo);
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

      // Ingreso con PIN (ADR-023). El error se devuelve tal cual: la pantalla distingue 401 de 429.
      loginConPin: async (telefonoLocal: string, pin: string, dispositivo?: string | null) => {
        set({ isLoading: true, error: null });
        try {
          const response = await authApi.loginConPin(telefonoLocal, pin, dispositivo);
          set(iniciarSesion(response));
          guardarLocalDispositivo(response.telefonoLocal ?? telefonoLocal, response.nombreLocal, response.dispositivo);
        } catch (caught) {
          set({ isLoading: false, isAuthenticated: false });
          throw caught;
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
