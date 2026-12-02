/**
 * API de la personalización del bot y del simulador (`/api/local/mi-local/bot/**`, ADR-010).
 * Solo ADMIN y SUPERADMIN. El `telefonoLocal` lo agrega el interceptor de `apiClient`
 * (SUPERADMIN lo manda explícito); el backend igual resuelve el local con `TenantGuard`.
 *
 * El interruptor `botActivo` vive en la configuración del local
 * (`GET/PUT /api/local/mi-local/configuracion`, ADR-005).
 */

import axios from "axios";
import { apiClient } from "./axios";
import type {
  PersonalizacionBot,
  PlantillaBot,
  SimulacionRequest,
  SimulacionResponse,
} from "@/types/bot";

type Opciones = { signal?: AbortSignal };

const numONull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Normaliza lo que llega del backend (BigDecimal como string, listas ausentes). */
function normalizar(p: PersonalizacionBot): PersonalizacionBot {
  return {
    ...p,
    plantilla: p.plantilla ?? null,
    mensajes: {
      saludo: p.mensajes?.saludo ?? null,
      fueraDeHorario: p.mensajes?.fueraDeHorario ?? null,
    },
    negocio: {
      zonasEnvio: p.negocio?.zonasEnvio ?? [],
      costoEnvio: numONull(p.negocio?.costoEnvio),
      mediosPago: p.negocio?.mediosPago ?? [],
      notas: p.negocio?.notas ?? null,
      promosDestacadas: p.negocio?.promosDestacadas ?? [],
    },
  };
}

export const botApi = {
  /** Personalización del local con los defaults aplicados. */
  get: async ({ signal }: Opciones = {}): Promise<PersonalizacionBot> => {
    const { data } = await apiClient.get<PersonalizacionBot>("/local/mi-local/bot", { signal });
    return normalizar(data);
  },

  /** Reemplazo total: lo que va `null` vuelve al default. 400 con `validationErrors` por ruta. */
  guardar: async (personalizacion: PersonalizacionBot): Promise<PersonalizacionBot> => {
    const { data } = await apiClient.put<PersonalizacionBot>("/local/mi-local/bot", personalizacion);
    return normalizar(data);
  },

  plantillas: async ({ signal }: Opciones = {}): Promise<PlantillaBot[]> => {
    const { data } = await apiClient.get<PlantillaBot[]>("/local/mi-local/bot/plantillas", { signal });
    return data;
  },

  /**
   * Corre el bot con el borrador sin guardar. Requiere BOT_WHATSAPP (402 si no). Tope diario
   * de pruebas por local: 429 al superarlo (ADR-015).
   */
  simular: async (request: SimulacionRequest, { signal }: Opciones = {}): Promise<SimulacionResponse> => {
    const { data } = await apiClient.post<SimulacionResponse>("/local/mi-local/bot/simulacion", request, {
      signal,
      // el modelo puede tardar más que el timeout común
      timeout: 90_000,
    });
    return { ...data, acciones: data.acciones ?? [] };
  },

  /** Estado del interruptor del bot (`botActivo` de la configuración del local). */
  getActivo: async ({ signal }: Opciones = {}): Promise<boolean> => {
    const { data } = await apiClient.get<{ botActivo?: boolean | null }>("/local/mi-local/configuracion", { signal });
    // la entidad lo inicializa en true: null/ausente = activo
    return data.botActivo !== false;
  },

  /** Prende o pausa el bot (PUT parcial de la configuración: solo viaja `botActivo`). */
  setActivo: async (activo: boolean): Promise<boolean> => {
    const { data } = await apiClient.put<{ botActivo?: boolean | null }>("/local/mi-local/configuracion", {
      botActivo: activo,
    });
    return data.botActivo !== false;
  },
};

/** `true` si el plan no incluye el bot (o está vencido): HTTP 402. */
export function esPlanSinBot(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 402;
}

/** `true` si el local ya usó las pruebas del simulador del día: HTTP 429 (ADR-015). */
export function esLimiteDiario(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 429;
}

/** `true` si la request se canceló. */
export function esCancelacion(error: unknown): boolean {
  return axios.isCancel(error) || (axios.isAxiosError(error) && error.code === "ERR_CANCELED");
}

/**
 * Errores de validación de un 400 (`{"negocio.notas": "..."}`), o `null` si no es un 400 de
 * validación. El backend manda un string por campo; se acepta también una lista por las dudas.
 */
export function erroresDeValidacion(error: unknown): Record<string, string> | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 400) return null;
  const crudos = (error.response.data as { validationErrors?: Record<string, unknown> } | undefined)?.validationErrors;
  if (!crudos || typeof crudos !== "object") return null;
  const out: Record<string, string> = {};
  for (const [ruta, valor] of Object.entries(crudos)) {
    const mensaje = Array.isArray(valor) ? valor.filter((v) => typeof v === "string").join(" ") : String(valor ?? "");
    if (mensaje) out[ruta] = mensaje;
  }
  return Object.keys(out).length ? out : null;
}
