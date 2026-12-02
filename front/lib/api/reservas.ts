/**
 * API de reservas del panel (`/api/local/reservas`, ADR-012).
 *
 * El local sale del JWT (ADR-001): `telefonoLocal` es opcional y solo lo usa el SUPERADMIN.
 * Todas las respuestas son `ReservaResponseDTO` (con mesas y `horaFin`).
 * Requiere `SISTEMA_RESERVAS` en el plan: sin la feature o con el plan vencido, 402
 * (ADR-015, ver `esPlanSinReservas`).
 */

import axios from "axios";
import { apiClient } from "./axios";
import type { ReservaDTO, ReservaResponseDTO, ReservaQueryParams } from "@/types/api";

export const reservasApi = {
  /** Reservas de un día (`yyyy-MM-dd`; sin fecha, hoy en hora argentina), ordenadas por hora. */
  getDelDia: async (fecha?: string, telefonoLocal?: string): Promise<ReservaResponseDTO[]> => {
    const { data } = await apiClient.get<ReservaResponseDTO[]>("/local/reservas", {
      params: { fecha, telefonoLocal },
    });
    return data;
  },

  /** Crea una reserva: el backend valida horario, turno, cupo y asigna mesas libres. */
  create: async (reserva: ReservaDTO, telefonoLocal?: string): Promise<ReservaResponseDTO> => {
    const { data } = await apiClient.post<ReservaResponseDTO>("/local/reserva", reserva, {
      params: { telefonoLocal },
    });
    return data;
  },

  getById: async (id: number, telefonoLocal?: string): Promise<ReservaResponseDTO> => {
    const { data } = await apiClient.get<ReservaResponseDTO>(`/local/reservas/${id}`, { params: { telefonoLocal } });
    return data;
  },

  /** Registra el gasto y finaliza la reserva (409 si ya estaba cerrada). */
  registrarGasto: async (id: number, gastoTotal: number, telefonoLocal?: string): Promise<ReservaResponseDTO> => {
    const { data } = await apiClient.patch<ReservaResponseDTO>(`/local/reservas/${id}/gasto`, null, {
      params: { telefonoLocal, gastoTotal },
    });
    return data;
  },

  /** Cancela la reserva (409 si ya estaba cerrada). */
  cancelar: async (id: number, telefonoLocal?: string): Promise<ReservaResponseDTO> => {
    const { data } = await apiClient.delete<ReservaResponseDTO>(`/local/reservas/${id}`, {
      params: { telefonoLocal },
    });
    return data;
  },

  /** Reservas entre dos fechas (ambas inclusive). */
  getByRango: async (params: ReservaQueryParams): Promise<ReservaResponseDTO[]> => {
    const { data } = await apiClient.get<ReservaResponseDTO[]>("/local/reservas/rango", { params });
    return data;
  },
};

/** `true` si el plan no incluye reservas (o está vencido): HTTP 402. */
export function esPlanSinReservas(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 402;
}
