/**
 * API de estados editables (ADR-017). El local lo resuelve el backend con el usuario
 * autenticado (ADR-001); SUPERADMIN pasa `telefonoLocal`.
 */

import { apiClient } from "./axios";
import type { CatalogoEstados, FaseEditable, FlujoEstados, PlantillaEstados } from "@/types/estados";

function params(telefonoLocal?: string | null) {
  return telefonoLocal ? { telefonoLocal } : undefined;
}

export const estadosApi = {
  /** Flujo efectivo del local: fases (nombre, color, aviso, salteado) y transiciones. Todos los roles. */
  get: async (telefonoLocal?: string | null): Promise<FlujoEstados> => {
    const { data } = await apiClient.get<FlujoEstados>("/local/estados", { params: params(telefonoLocal) });
    return data;
  },

  /** Guarda la configuración de las fases. Solo ADMIN/SUPERADMIN. */
  guardar: async (fases: FaseEditable[], telefonoLocal?: string | null): Promise<FlujoEstados> => {
    const { data } = await apiClient.put<FlujoEstados>("/local/estados", { fases }, { params: params(telefonoLocal) });
    return data;
  },

  /** Reemplaza todo por una plantilla. Solo ADMIN/SUPERADMIN. */
  aplicarPlantilla: async (plantilla: PlantillaEstados, telefonoLocal?: string | null): Promise<FlujoEstados> => {
    const { data } = await apiClient.post<FlujoEstados>(
      "/local/estados/plantilla",
      { plantilla },
      { params: params(telefonoLocal) }
    );
    return data;
  },

  /** Plantillas de estados y rubros. Solo ADMIN/SUPERADMIN. */
  catalogo: async (): Promise<CatalogoEstados> => {
    const { data } = await apiClient.get<CatalogoEstados>("/local/estados/catalogo");
    return data;
  },
};
