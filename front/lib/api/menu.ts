/**
 * API Service del menú del local (`GET /api/menu/{telefonoLocal}`).
 *
 * Es el mismo catálogo que usan el bot y el menú público: categorías activas con sus
 * productos no agotados (los sin categoría llegan al final en "Otros") y las modalidades
 * que acepta el local. Es público, así que lo puede leer cualquier rol del panel —incluido
 * MOSTRADOR, que no tiene acceso a `/api/admin/productos`—.
 */

import { apiClient } from "./axios";

export interface ExtraMenu {
  id: number;
  nombre: string;
  precioAdicional: number;
  activo?: boolean | null;
  esObligatorio?: boolean | null;
}

export interface PromocionMenu {
  /** "HH:mm" o "HH:mm:ss"; `null` = todo el día. */
  horaInicio?: string | null;
  horaFin?: string | null;
  /** JSON con días en inglés: `["MONDAY","FRIDAY"]`; `null`/vacío = todos los días. */
  diasPromocion?: string | null;
}

export interface ProductoMenu {
  id: number;
  nombre: string;
  descripcion?: string | null;
  /** Precio de lista (sin promo). */
  precio: number;
  precioPromocion?: number | null;
  tienePromocion?: boolean | null;
  disponible?: boolean | null;
  estaAgotado?: boolean | null;
  esExtra?: boolean | null;
  extrasDisponibles?: ExtraMenu[];
  promocion?: PromocionMenu | null;
}

export interface CategoriaMenu {
  id?: number | null;
  nombre: string;
  productos: ProductoMenu[];
}

export interface MenuLocal {
  local?: { nombre?: string; direccion?: string; telefono?: string };
  categorias: CategoriaMenu[];
  /** "DELIVERY" y/o "RETIRAR". */
  modalidadesPermitidas: string[];
  /** Costo de envío de los pedidos DELIVERY (0 = sin costo; null si el local no hace delivery). */
  costoEnvio?: number | null;
}

export const menuApi = {
  get: async (telefonoLocal: string, { signal }: { signal?: AbortSignal } = {}): Promise<MenuLocal> => {
    const { data } = await apiClient.get<MenuLocal>(`/menu/${encodeURIComponent(telefonoLocal)}`, { signal });
    return data;
  },
};
