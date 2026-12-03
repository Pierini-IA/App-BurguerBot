/**
 * Roles de usuario en el sistema (coincide con backend)
 */
export enum Rol {
  SUPERADMIN = "ROLE_SUPERADMIN",
  ADMIN = "ROLE_ADMIN",
  COCINA = "ROLE_COCINA",
  MOSTRADOR = "ROLE_MOSTRADOR",
  MOZO = "ROLE_MOZO",
}

/**
 * Interface de Usuario (coincide con UsuarioDTO del backend)
 */
export interface Usuario {
  id?: number; // Opcional porque el JWT no devuelve id
  username: string;
  rol: Rol;
  localId?: number; // Solo para roles de un local (ADMIN, COCINA, MOSTRADOR)
  localNombre?: string; // Solo para roles de un local
  telefonoLocal?: string; // Solo para roles de un local
  email?: string | null; // Opcional: bienvenida y recuperar contraseña
}

/**
 * Credenciales de login (coincide con backend)
 */
export interface LoginCredentials {
  username: string;
  password: string;
}

/**
 * Respuesta de login desde el backend (coincide con JwtResponseDTO)
 */
export interface LoginResponse {
  token: string;
  type: string; // "Bearer"
  username: string;
  rol: string; // "ROLE_SUPERADMIN", "ROLE_ADMIN", "ROLE_COCINA", "ROLE_MOSTRADOR"
  telefonoLocal?: string;
  /** Nombre del local (ADR-023): se guarda en el dispositivo para el ingreso con PIN. */
  nombreLocal?: string | null;
  /**
   * Token del dispositivo para el ingreso con PIN (ADR-023): se guarda con el local vinculado y
   * se manda en cada PIN, así los intentos fallidos se cuentan por dispositivo y no por local.
   */
  dispositivo?: string | null;
}

/**
 * Datos para crear usuario (coincide con UsuarioCreateDTO)
 */
export interface UsuarioCreateData {
  username: string;
  password: string;
  rol: Rol;
  telefonoLocal?: string; // Requerido si rol no es SUPERADMIN
  email?: string; // Opcional; si viene, recibe la bienvenida por email
}
