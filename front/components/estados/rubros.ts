import type { Rubro } from "@/types/estados";

/**
 * Rubros que el superadmin elige al dar de alta un local (ADR-017). Copia de `Rubro` del
 * backend solo para el selector: `GET /api/local/estados/catalogo` exige un rol de local.
 */
export const RUBROS: ReadonlyArray<{ id: Rubro; nombre: string }> = [
  { id: "HAMBURGUESERIA", nombre: "Hamburguesería" },
  { id: "PIZZERIA", nombre: "Pizzería" },
  { id: "HELADERIA", nombre: "Heladería" },
  { id: "CAFE", nombre: "Café" },
  { id: "RESTAURANTE", nombre: "Restaurante" },
  { id: "ROTISERIA", nombre: "Rotisería" },
  { id: "CERVECERIA", nombre: "Cervecería / bar" },
  { id: "PANADERIA", nombre: "Panadería / pastelería" },
  { id: "OTRO", nombre: "Otro" },
];

export const RUBRO_IDS = RUBROS.map((r) => r.id) as [Rubro, ...Rubro[]];

export function nombreRubro(rubro: Rubro | string | null | undefined): string | null {
  if (!rubro) return null;
  return RUBROS.find((r) => r.id === rubro)?.nombre ?? rubro;
}
