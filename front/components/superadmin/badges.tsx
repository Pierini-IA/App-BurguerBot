import { AlertTriangle, CircleCheck, CircleOff, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { PlanSuscripcion } from "@/types/local";
import { Rol } from "@/types/usuario";
import { PLANES, ROLES, type EstadoPlan } from "./plan";

/** Pastilla base: texto con contraste AA en claro y oscuro (no usa el dorado como texto). */
const pill = "inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-2.5 py-0.5 text-xs font-medium";

const PLAN_CLASES: Record<PlanSuscripcion, string> = {
  [PlanSuscripcion.BASICO]: "border-border bg-muted text-foreground",
  [PlanSuscripcion.ESTANDAR]: "border-brand-ink/40 bg-primary/10 text-foreground",
  [PlanSuscripcion.PREMIUM]: "border-transparent bg-primary text-primary-foreground",
};

export function PlanBadge({ plan }: { plan?: PlanSuscripcion }) {
  if (!plan) return <span className="text-sm text-muted-foreground">Sin plan</span>;
  return <span className={cn(pill, PLAN_CLASES[plan])}>{PLANES[plan].nombre}</span>;
}

const ESTADO: Record<EstadoPlan, { texto: string; clases: string; Icono: typeof CircleCheck }> = {
  activo: {
    texto: "Activo",
    clases: "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
    Icono: CircleCheck,
  },
  "por-vencer": {
    texto: "Vence pronto",
    clases: "border-amber-600/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
    Icono: Clock,
  },
  vencido: {
    texto: "Vencido",
    clases: "border-destructive/40 bg-destructive/10 text-destructive",
    Icono: AlertTriangle,
  },
  suspendido: {
    texto: "Suspendido",
    clases: "border-border bg-muted text-muted-foreground",
    Icono: CircleOff,
  },
  "sin-plan": {
    texto: "Sin plan",
    clases: "border-border bg-muted text-muted-foreground",
    Icono: CircleOff,
  },
};

export function EstadoPlanBadge({ estado }: { estado: EstadoPlan }) {
  const { texto, clases, Icono } = ESTADO[estado];
  return (
    <span className={cn(pill, clases)}>
      <Icono className="size-3.5" aria-hidden="true" />
      {texto}
    </span>
  );
}

export const ESTADO_TEXTO: Record<EstadoPlan, string> = Object.fromEntries(
  Object.entries(ESTADO).map(([k, v]) => [k, v.texto])
) as Record<EstadoPlan, string>;

const ROL_CLASES: Record<Rol, string> = {
  [Rol.SUPERADMIN]: "border-transparent bg-secondary text-secondary-foreground",
  [Rol.ADMIN]: "border-transparent bg-primary text-primary-foreground",
  [Rol.COCINA]: "border-border bg-muted text-foreground",
  [Rol.MOSTRADOR]: "border-border bg-card text-foreground",
  [Rol.MOZO]: "border-border bg-card text-foreground",
};

export function RolBadge({ rol }: { rol: Rol }) {
  return <span className={cn(pill, ROL_CLASES[rol] ?? "border-border")}>{ROLES[rol]?.nombre ?? rol}</span>;
}
