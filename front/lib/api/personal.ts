/**
 * Personal del local y su PIN (`/api/admin/personal`, ADR-023). Solo ADMIN (y SUPERADMIN).
 * El PIN nunca vuelve del backend: solo si la persona tiene uno.
 */

import { apiClient } from "./axios";

export interface PersonaLocal {
  id: number;
  username: string;
  /** `ROLE_MOZO`, `ROLE_MOSTRADOR` o `ROLE_COCINA`. */
  rol: string;
  /** Mozo y mostrador pueden entrar con PIN; cocina no. */
  puedePin: boolean;
  tienePin: boolean;
}

export const personalApi = {
  listar: async ({ signal }: { signal?: AbortSignal } = {}): Promise<PersonaLocal[]> => {
    const { data } = await apiClient.get<PersonaLocal[]>("/admin/personal", { signal });
    return data;
  },

  /** Define o cambia el PIN (de 4 a 6 números). 409 si otra persona del local ya lo usa. */
  definirPin: async (id: number, pin: string): Promise<PersonaLocal> => {
    const { data } = await apiClient.put<PersonaLocal>(`/admin/personal/${id}/pin`, { pin });
    return data;
  },

  quitarPin: async (id: number): Promise<PersonaLocal> => {
    const { data } = await apiClient.delete<PersonaLocal>(`/admin/personal/${id}/pin`);
    return data;
  },
};
