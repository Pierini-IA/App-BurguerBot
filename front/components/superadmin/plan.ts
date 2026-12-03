import { PlanSuscripcion, type Local } from "@/types/local";
import { Rol } from "@/types/usuario";

/** Datos de presentación de cada plan de suscripción. */
export const PLANES: Record<PlanSuscripcion, { nombre: string; precio: string }> = {
  [PlanSuscripcion.BASICO]: { nombre: "Básico", precio: "$35.000/mes" },
  [PlanSuscripcion.ESTANDAR]: { nombre: "Estándar", precio: "$75.000/mes" },
  [PlanSuscripcion.PREMIUM]: { nombre: "Premium", precio: "$125.000/mes" },
};

export const PLANES_ORDEN = [PlanSuscripcion.BASICO, PlanSuscripcion.ESTANDAR, PlanSuscripcion.PREMIUM] as const;

/** Nombre legible de cada rol (sin el prefijo `ROLE_`). */
export const ROLES: Record<Rol, { nombre: string; descripcion: string }> = {
  [Rol.SUPERADMIN]: { nombre: "Superadmin", descripcion: "Administra Platto: locales y usuarios." },
  [Rol.ADMIN]: { nombre: "Admin", descripcion: "Gestiona un local: menú, pedidos y reportes." },
  [Rol.COCINA]: { nombre: "Cocina", descripcion: "Ve y avanza la cola de cocina de su local." },
  [Rol.MOSTRADOR]: { nombre: "Mostrador", descripcion: "Toma y entrega pedidos en el mostrador." },
  [Rol.MOZO]: { nombre: "Mozo", descripcion: "Atiende las mesas del salón desde el celular." },
};

export const ROLES_ORDEN = [Rol.SUPERADMIN, Rol.ADMIN, Rol.COCINA, Rol.MOSTRADOR, Rol.MOZO] as const;

/** Días antes del vencimiento en los que el plan se marca como "vence pronto". */
export const DIAS_AVISO_VENCIMIENTO = 7;

export type EstadoPlan = "activo" | "por-vencer" | "vencido" | "suspendido" | "sin-plan";

/** Fecha de hoy en formato `YYYY-MM-DD`, en la zona horaria del navegador. */
export function hoyISO(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Suma días a una fecha `YYYY-MM-DD` sin pasar por UTC. */
function sumarDias(iso: string, dias: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const fecha = new Date(y, m - 1, d + dias);
  const mm = String(fecha.getMonth() + 1).padStart(2, "0");
  const dd = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mm}-${dd}`;
}

/**
 * Estado del plan de un local. Las fechas llegan como `YYYY-MM-DD` (LocalDate del backend),
 * así que se comparan como texto: no se convierten a `Date` para no correrse un día por UTC.
 */
export function estadoPlan(local: Pick<Local, "planSuscripcion" | "planActivo" | "fechaFinPlan">, hoy = hoyISO()): EstadoPlan {
  if (!local.planSuscripcion) return "sin-plan";
  if (local.planActivo === false) return "suspendido";
  const fin = local.fechaFinPlan?.slice(0, 10);
  if (fin && fin < hoy) return "vencido";
  if (fin && fin <= sumarDias(hoy, DIAS_AVISO_VENCIMIENTO)) return "por-vencer";
  return "activo";
}

/** `2026-12-31` → `31/12/2026`. Sin fecha devuelve el texto de respaldo. */
export function formatearFecha(iso?: string | null, sinFecha = "Sin vencimiento"): string {
  if (!iso) return sinFecha;
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return sinFecha;
  return `${d}/${m}/${y}`;
}
