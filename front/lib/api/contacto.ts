import axios from "axios";
import { env } from "@/lib/config/env";
import { defaults } from "@/lib/config/defaults";

/** Body de `POST /api/public/contacto` (formulario de la landing, ADR-014). */
export interface ContactoPayload {
  nombre: string;
  email: string;
  telefono?: string;
  negocio?: string;
  mensaje: string;
  /** Honeypot: el formulario lo oculta; una persona lo deja vacío. */
  sitioWeb?: string;
}

/**
 * Endpoint público: usa axios directo (sin el `apiClient`) para no mandar el JWT ni el
 * `telefonoLocal` de una sesión abierta, y para que un 401 no dispare el logout.
 * El backend responde 200 con un mensaje genérico, 400 si el body es inválido y 429 si se
 * mandaron demasiados mensajes seguidos.
 */
export const contactoApi = {
  enviar: async (payload: ContactoPayload): Promise<{ message: string }> => {
    const { data } = await axios.post<{ message: string }>(`${env.apiUrl}/public/contacto`, payload, {
      timeout: defaults.requestTimeout,
      headers: { "Content-Type": "application/json" },
    });
    return data;
  },
};
