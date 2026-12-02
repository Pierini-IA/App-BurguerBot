import { apiClient } from "./axios";
import { LoginCredentials, LoginResponse } from "@/types/usuario";
import { defaults } from "@/lib/config/defaults";
import { clearSessionCookie } from "@/lib/auth/session-cookie";

/**
 * API Service para autenticación
 * Maneja login, logout, registro y obtención de usuario actual
 */
export const authApi = {
  /**
   * Login con email o teléfono + password
   * @param credentials - Email/teléfono y contraseña
   * @returns Token JWT y datos del usuario
   */
  login: async (credentials: LoginCredentials): Promise<LoginResponse> => {
    const { data } = await apiClient.post<LoginResponse>("/auth/login", credentials);
    return data;
  },

  /**
   * Pide el email para restablecer la contraseña. El backend responde 200 igual
   * exista o no la cuenta (no revela qué emails están registrados); 429 si se pidió
   * demasiadas veces.
   */
  recuperarPassword: async (email: string): Promise<{ message: string }> => {
    const { data } = await apiClient.post<{ message: string }>("/auth/recuperar", { email });
    return data;
  },

  /**
   * Cambia la contraseña con el token del email. 400 si el token no existe, ya se usó o venció.
   */
  restablecerPassword: async (token: string, password: string): Promise<{ message: string }> => {
    const { data } = await apiClient.post<{ message: string }>("/auth/restablecer", { token, password });
    return data;
  },

  /**
   * Logout - Limpia localStorage y la cookie de sesión del proxy
   * En el futuro podría invalidar el token en backend
   */
  logout: (): void => {
    localStorage.removeItem(defaults.storage.token);
    localStorage.removeItem(defaults.storage.user);
    clearSessionCookie();
  },
};
