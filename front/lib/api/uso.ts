/**
 * API del uso del canal de chat (ADR-020).
 *
 * - `GET /local/uso?mes=YYYY-MM`: el `telefonoLocal` lo agrega el interceptor de `apiClient` y el
 *   backend igual lo fija al local del usuario (ADR-001).
 * - `GET /superadmin/uso?mes=YYYY-MM`: todos los locales (el interceptor no agrega teléfono en
 *   las rutas de superadmin).
 */

import { apiClient } from "./axios";
import type { UsoPorLocal, UsoResumen, UsoTotales } from "@/types/uso";

type Opciones = { signal?: AbortSignal };

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0);

function normalizarTotales(t: UsoTotales): UsoTotales {
  return {
    ...t,
    conversaciones: num(t.conversaciones),
    mensajesCliente: num(t.mensajesCliente),
    mensajesBot: num(t.mensajesBot),
    mensajesPersona: num(t.mensajesPersona),
    pedidosBot: num(t.pedidosBot),
    ventasBot: num(t.ventasBot),
    pedidosManuales: num(t.pedidosManuales),
    ventasManuales: num(t.ventasManuales),
    pedidosSalon: num(t.pedidosSalon),
    ventasSalon: num(t.ventasSalon),
    porcentajePedidosBot: t.porcentajePedidosBot === null || t.porcentajePedidosBot === undefined ? null : num(t.porcentajePedidosBot),
    reservasBot: num(t.reservasBot),
    derivaciones: num(t.derivaciones),
    conversacionesConPersona: num(t.conversacionesConPersona),
  };
}

export const usoApi = {
  /** Uso del local en el mes, con el mes anterior, el desglose por canal y la serie diaria. */
  getDelLocal: async (mes: string, { signal }: Opciones = {}): Promise<UsoResumen> => {
    const { data } = await apiClient.get<UsoResumen>("/local/uso", { params: { mes }, signal });
    return {
      ...data,
      totales: normalizarTotales(data.totales),
      anterior: normalizarTotales(data.anterior),
      porCanal: data.porCanal ?? [],
      diario: data.diario ?? [],
    };
  },

  /** Uso de todos los locales en el mes (superadmin). */
  getPorLocal: async (mes: string, { signal }: Opciones = {}): Promise<UsoPorLocal> => {
    const { data } = await apiClient.get<UsoPorLocal>("/superadmin/uso", { params: { mes }, signal });
    return { ...data, locales: (data.locales ?? []).map((l) => ({ ...l, totales: normalizarTotales(l.totales) })) };
  },
};
